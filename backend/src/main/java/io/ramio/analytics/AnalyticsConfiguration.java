package io.ramio.analytics;

import java.time.Clock;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;

@Configuration
public class AnalyticsConfiguration {
    @Bean
    Clock applicationClock() { return Clock.systemUTC(); }
}
