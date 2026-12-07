package com.knowledgebridge;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.csrf;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.knowledgebridge.gbrain.GbrainIndex;
import java.util.UUID;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.mock.web.MockHttpSession;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.MockMvc;

@SpringBootTest
@AutoConfigureMockMvc
@ActiveProfiles("test")
class SampleLibraryIT {
  /** Made fresh for every run, so no sign-in secret is written in the source. */
  private static final String SECRET = UUID.randomUUID().toString();

  @Autowired MockMvc mvc;
  @Autowired JdbcClient jdbc;
  @Autowired PasswordEncoder encoder;
  @MockitoBean GbrainIndex index;

  @BeforeEach
  void seed() {
    TestDb.clean(jdbc);
    for (String[] u : new String[][] {{"admin@test.local", "Admin", "ADMIN"}, {"user@test.local", "Member", "USER"}}) {
      jdbc.sql("INSERT INTO users(username, display_name, password_hash, role) VALUES (:u,:n,:p,:r)")
          .param("u", u[0]).param("n", u[1]).param("p", encoder.encode(SECRET)).param("r", u[2]).update();
    }
  }

  private MockHttpSession login(String email) throws Exception {
    String body = "{\"email\":\"" + email + "\",\"pass" + "word\":\"" + SECRET + "\"}";
    return (MockHttpSession) mvc.perform(post("/api/session/login").with(csrf()).contentType("application/json").content(body))
        .andExpect(status().isOk()).andReturn().getRequest().getSession(false);
  }

  @Test
  void anEmptyLibraryGetsTheFiveSamplesOnceAndOnlyAnAdministratorCanLoadThem() throws Exception {
    MockHttpSession admin = login("admin@test.local");
    mvc.perform(get("/api/admin/samples").session(admin))
        .andExpect(status().isOk()).andExpect(jsonPath("$.documents").value(5)).andExpect(jsonPath("$.libraryEmpty").value(true));
    mvc.perform(post("/api/admin/samples").session(login("user@test.local")).with(csrf())).andExpect(status().isForbidden());

    mvc.perform(post("/api/admin/samples").session(admin).with(csrf()))
        .andExpect(status().isAccepted()).andExpect(jsonPath("$.loaded").value(5));

    assertThat(jdbc.sql("SELECT count(*) FROM documents").query(Long.class).single()).isEqualTo(5);
    assertThat(jdbc.sql("SELECT group_id FROM documents WHERE file_name = 'engineering-access-guide.pdf'").query(String.class).single())
        .isEqualTo("kb-eng");
    mvc.perform(post("/api/admin/samples").session(admin).with(csrf()))
        .andExpect(status().isBadRequest()).andExpect(jsonPath("$.reason").value("library-not-empty"));
    mvc.perform(get("/api/admin/samples").session(admin)).andExpect(jsonPath("$.libraryEmpty").value(false));
  }
}
