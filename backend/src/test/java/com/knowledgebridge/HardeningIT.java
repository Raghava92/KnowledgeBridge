package com.knowledgebridge;

import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.header;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.knowledgebridge.gbrain.GbrainClient;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.MockMvc;

/** The health endpoint for uptime monitors and the response headers every API answer carries. */
@SpringBootTest
@AutoConfigureMockMvc
@ActiveProfiles("test")
class HardeningIT {
  @Autowired MockMvc mvc;
  @MockitoBean GbrainClient gbrain;

  @Test
  void healthIsPublicShowsOnlyTheStatusAndNothingElseIsExposed() throws Exception {
    mvc.perform(get("/actuator/health")).andExpect(status().isOk()).andExpect(jsonPath("$.status").value("UP"))
        .andExpect(jsonPath("$.components").doesNotExist()).andExpect(jsonPath("$.details").doesNotExist());
    mvc.perform(get("/actuator/health/liveness")).andExpect(status().isOk());
    for (String path : new String[] {"/actuator/env", "/actuator/beans", "/actuator/heapdump", "/actuator/metrics", "/actuator"}) {
      mvc.perform(get(path)).andExpect(status().is4xxClientError());
    }
  }

  @Test
  void apiAnswersCarryHardeningHeadersAndHstsOnlyOverHttps() throws Exception {
    mvc.perform(get("/api/session")).andExpect(header().string("Referrer-Policy", "no-referrer"))
        .andExpect(header().string("X-Content-Type-Options", "nosniff")).andExpect(header().string("X-Frame-Options", "DENY"))
        .andExpect(header().exists("Permissions-Policy")).andExpect(header().doesNotExist("Strict-Transport-Security"));
    mvc.perform(get("/api/session").secure(true)).andExpect(header().string("Strict-Transport-Security", org.hamcrest.Matchers.containsString("max-age=31536000")));
  }
}
