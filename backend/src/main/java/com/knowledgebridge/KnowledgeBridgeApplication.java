package com.knowledgebridge;

import com.knowledgebridge.gbrain.GbrainProperties;
import java.util.concurrent.Executor;
import java.util.concurrent.Executors;
import org.springframework.boot.SpringApplication;
import org.springframework.boot.autoconfigure.SpringBootApplication;
import org.springframework.boot.context.properties.EnableConfigurationProperties;
import org.springframework.context.annotation.Bean;
import org.springframework.scheduling.annotation.EnableAsync;

@SpringBootApplication
@EnableAsync
@org.springframework.scheduling.annotation.EnableScheduling
@EnableConfigurationProperties({GbrainProperties.class, com.knowledgebridge.ai.OpenRouterProperties.class,
    com.knowledgebridge.media.MediaProperties.class})
public class KnowledgeBridgeApplication {
  public static void main(String[] args) {
    SpringApplication.run(KnowledgeBridgeApplication.class, args);
  }

  /** One worker: GBrain on PGLite has a single writer, so ingestion is serialized. */
  @Bean(name = "ingestExecutor")
  Executor ingestExecutor() {
    return Executors.newSingleThreadExecutor(runnable -> {
      Thread thread = new Thread(runnable, "ingest");
      thread.setDaemon(true);
      return thread;
    });
  }
}
