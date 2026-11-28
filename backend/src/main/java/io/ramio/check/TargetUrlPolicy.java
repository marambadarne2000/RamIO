package io.ramio.check;

import java.net.URI;
import java.net.URISyntaxException;
import java.util.Locale;
import org.springframework.stereotype.Component;

/** Public-domain URL validation; connection DNS separately enforces public-unicast addresses. */
@Component
public class TargetUrlPolicy {
    private final MonitorProperties properties;

    public TargetUrlPolicy(MonitorProperties properties) {
        this.properties = properties;
    }

    public URI validate(String value) {
        if (value == null || value.isBlank() || value.length() > 2048) {
            throw new InvalidTargetException("Provide a URL of up to 2048 characters.");
        }
        try {
            URI uri = new URI(value.trim());
            String scheme = uri.getScheme() == null ? "" : uri.getScheme().toLowerCase(Locale.ROOT);
            String host = uri.getHost() == null ? "" : uri.getHost().toLowerCase(Locale.ROOT);
            if ((!scheme.equals("http") && !scheme.equals("https")) || host.isBlank()
                    || uri.getRawUserInfo() != null || uri.getRawFragment() != null
                    || (uri.getPort() != -1 && uri.getPort() != (scheme.equals("https") ? 443 : 80))) {
                throw new InvalidTargetException("Use an HTTP(S) URL with its default port, without credentials or a fragment.");
            }
            if (!properties.permitsHost(host)) {
                throw new InvalidTargetException("Use a public domain name permitted by this server; local names and IP literals are not supported.");
            }
            // Preserve raw path/query (including escapes); never decode and rebuild them.
            String path = uri.getRawPath().isEmpty() ? "/" : uri.getRawPath();
            String canonical = new URI(scheme + "://" + host + path
                    + (uri.getRawQuery() == null ? "" : "?" + uri.getRawQuery())).toASCIIString();
            if (canonical.length() > 2048) {
                throw new InvalidTargetException("The encoded URL must contain at most 2048 characters.");
            }
            return new URI(canonical);
        } catch (URISyntaxException exception) {
            throw new InvalidTargetException("Provide a valid HTTP(S) URL.");
        }
    }
}
