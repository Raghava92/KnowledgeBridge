package com.knowledgebridge.auth;

import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import java.io.IOException;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.http.HttpMethod;
import org.springframework.http.HttpStatus;
import org.springframework.security.authentication.AuthenticationManager;
import org.springframework.security.authentication.ProviderManager;
import org.springframework.security.authentication.dao.DaoAuthenticationProvider;
import org.springframework.security.config.annotation.web.builders.HttpSecurity;
import org.springframework.security.config.annotation.web.configurers.AbstractHttpConfigurer;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.security.web.SecurityFilterChain;
import org.springframework.security.web.authentication.HttpStatusEntryPoint;
import org.springframework.security.web.context.HttpSessionSecurityContextRepository;
import org.springframework.security.web.context.SecurityContextRepository;
import org.springframework.security.web.csrf.CookieCsrfTokenRepository;
import org.springframework.security.web.csrf.CsrfFilter;
import org.springframework.security.web.csrf.CsrfToken;
import org.springframework.security.web.csrf.CsrfTokenRequestAttributeHandler;
import org.springframework.web.filter.OncePerRequestFilter;

@Configuration
public class SecurityConfig {
  /** Only this site's own scripts, styles, fonts and connections; no framing by other sites; no plugins. */
  static final String CONTENT_SECURITY_POLICY = "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; "
      + "img-src 'self' data: blob: https:; font-src 'self' data:; connect-src 'self'; frame-src 'self' blob:; "
      + "object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'";

  /** The time source for second-factor codes; tests replace it to move time without waiting. */
  @Bean
  java.time.Clock clock() {
    return java.time.Clock.systemUTC();
  }

  @Bean
  PasswordEncoder passwordEncoder() {
    return new PasswordHashing();
  }

  @Bean
  SecurityContextRepository securityContextRepository() {
    return new HttpSessionSecurityContextRepository();
  }

  @Bean
  AuthenticationManager authenticationManager(UserRepository users, PasswordEncoder encoder) {
    DaoAuthenticationProvider provider = new DaoAuthenticationProvider(users);
    provider.setPasswordEncoder(encoder);
    // A password that still has an older hash is re-hashed with the current algorithm right after it verifies.
    provider.setUserDetailsPasswordService(users);
    return new ProviderManager(provider);
  }

  @Bean
  SecurityFilterChain chain(HttpSecurity http, SecurityContextRepository repository, UserRepository users, SecondFactorPolicy secondFactor,
      DeviceSessions devices, SecurityStore security, StepUpSettings stepUpSettings,
      @org.springframework.beans.factory.annotation.Value("${kb.security.admin-idle-minutes:30}") long adminIdleMinutes,
      @org.springframework.beans.factory.annotation.Value("${kb.security.admin-session-hours:8}") long adminHours,
      @org.springframework.beans.factory.annotation.Value("${kb.security.user-session-hours:24}") long userHours,
      @org.springframework.beans.factory.annotation.Value("${kb.security.step-up:true}") boolean stepUp) throws Exception {
    http.csrf(csrf -> csrf.csrfTokenRepository(CookieCsrfTokenRepository.withHttpOnlyFalse())
            .csrfTokenRequestHandler(new CsrfTokenRequestAttributeHandler()))
        .addFilterAfter(new CsrfCookieFilter(), CsrfFilter.class)
        .addFilterAfter(new UserStateFilter(users), org.springframework.security.web.context.SecurityContextHolderFilter.class)
        .addFilterAfter(new SessionLifetimeFilter(java.time.Duration.ofMinutes(adminIdleMinutes), java.time.Duration.ofHours(adminHours),
            java.time.Duration.ofHours(userHours), System::currentTimeMillis), UserStateFilter.class)
        .addFilterAfter(new DeviceSessionFilter(devices, System::currentTimeMillis), SessionLifetimeFilter.class)
        .addFilterAfter(new StepUpFilter(System::currentTimeMillis, stepUp, userId -> security.profile(userId).passwordEnabled(),
            stepUpSettings::required), DeviceSessionFilter.class)
        .addFilterAfter(new SecuritySetupFilter(secondFactor), StepUpFilter.class)
        .securityContext(context -> context.securityContextRepository(repository))
        .headers(headers -> headers
            .httpStrictTransportSecurity(hsts -> hsts.includeSubDomains(true).maxAgeInSeconds(31_536_000)) // only sent over https
            .referrerPolicy(referrer -> referrer.policy(org.springframework.security.web.header.writers.ReferrerPolicyHeaderWriter.ReferrerPolicy.NO_REFERRER))
            .permissionsPolicyHeader(policy -> policy.policy("camera=(), microphone=(), geolocation=(), payment=()"))
            // The same policy the Caddy front end sends, so a deployment without it is protected too.
            .contentSecurityPolicy(csp -> csp.policyDirectives(CONTENT_SECURITY_POLICY)))
        .formLogin(AbstractHttpConfigurer::disable)
        .httpBasic(AbstractHttpConfigurer::disable)
        .logout(AbstractHttpConfigurer::disable)
        .exceptionHandling(e -> e
            .authenticationEntryPoint(new HttpStatusEntryPoint(HttpStatus.UNAUTHORIZED))
            .accessDeniedHandler((req, res, ex) -> res.sendError(HttpStatus.FORBIDDEN.value())))
        .authorizeHttpRequests(auth -> auth
            .requestMatchers(HttpMethod.GET, "/api/session").permitAll()
            .requestMatchers(HttpMethod.POST, "/api/session/login").permitAll()
            .requestMatchers(HttpMethod.GET, "/actuator/health", "/actuator/health/**").permitAll()
            .requestMatchers(HttpMethod.GET, "/api/security/public", "/api/security/sso/**", "/api/setup").permitAll()
            .requestMatchers(HttpMethod.POST, "/api/setup/first-admin", "/api/setup/replace-admin", "/api/setup/demo/*").permitAll()
            .requestMatchers(HttpMethod.POST, "/api/security/begin", "/api/security/flows/*/advance").permitAll()
            .requestMatchers(HttpMethod.DELETE, "/api/security/flows/*").permitAll()
            .requestMatchers("/api/trash/**", "/api/trash", "/api/admin/**").hasRole("ADMIN")
            .requestMatchers(HttpMethod.GET, "/api/knowledge/**", "/api/knowledge").authenticated()
            .requestMatchers("/api/knowledge/**", "/api/knowledge").hasRole("ADMIN")
            .anyRequest().authenticated());
    return http.build();
  }

  /** Forces the deferred CSRF token to be generated so the XSRF-TOKEN cookie reaches the SPA. */
  static final class CsrfCookieFilter extends OncePerRequestFilter {
    @Override
    protected void doFilterInternal(HttpServletRequest request, HttpServletResponse response, FilterChain chain)
        throws ServletException, IOException {
      CsrfToken token = (CsrfToken) request.getAttribute(CsrfToken.class.getName());
      if (token != null) token.getToken();
      chain.doFilter(request, response);
    }
  }
}
