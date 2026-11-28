package io.ramio.check;

import java.time.Duration;
import java.util.Set;
import org.springframework.boot.context.properties.ConfigurationProperties;

@ConfigurationProperties("ramio.monitor")
public record MonitorProperties(Set<String> allowedHosts, Duration timeout, Duration connectTimeout) {
    public MonitorProperties {
        allowedHosts = allowedHosts == null ? Set.of("example.com", "www.example.com") : Set.copyOf(allowedHosts);
        timeout = timeout == null ? Duration.ofSeconds(5) : timeout;
        connectTimeout = connectTimeout == null ? Duration.ofSeconds(3) : connectTimeout;
        if (timeout.isNegative() || timeout.isZero() || timeout.compareTo(Duration.ofSeconds(30)) > 0
                || connectTimeout.isNegative() || connectTimeout.isZero() || connectTimeout.compareTo(timeout) > 0) {
            throw new IllegalArgumentException("Monitor timeouts must be positive, connect <= request <= 30 seconds");
        }
    }

    /** '*' enables arbitrary public domain names; DNS addresses are still checked for every connection. */
    public boolean permitsHost(String host) {
        return PublicHostnamePolicy.isDomain(host) && (allowedHosts.contains("*") || allowedHosts.contains(host));
    }
}
