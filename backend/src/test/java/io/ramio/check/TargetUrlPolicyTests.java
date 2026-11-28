package io.ramio.check;

import java.util.Set;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

class TargetUrlPolicyTests {
    private final TargetUrlPolicy policy = new TargetUrlPolicy(new MonitorProperties(null, null, null));
    private final TargetUrlPolicy publicPolicy = new TargetUrlPolicy(new MonitorProperties(Set.of("*"), null, null));

    @ParameterizedTest
    @ValueSource(strings = {"https://shop.super-pharm.co.il/", "https://www.wikipedia.org/", "https://sub.example.com/path?q=x", "https://xn--4dbib.he/"})
    void publicModeAcceptsDomainsWithoutPerDomainConfiguration(String url) {
        assertThat(publicPolicy.validate(url).toString()).isEqualTo(url);
    }

    @ParameterizedTest
    @ValueSource(strings = {"http://localhost", "http://api.localhost", "http://router.local", "https://metadata.google.internal/", "http://device.lan", "http://host.home", "http://1.0.0.127.in-addr.arpa", "http://127.0.0.1", "http://[::1]", "http://169.254.169.254", "http://2130706433", "http://0x7f000001", "http://0177.0.0.1", "https://-bad.example.com", "https://bad-.example.com", "https://example.com./", "https://example.com:8443/", "https://user:pass@example.com", "file:///etc/passwd", "https://example.com/#x"})
    void publicModeStillRejectsLocalMalformedAndNonHttpTargets(String url) {
        assertThatThrownBy(() -> publicPolicy.validate(url)).isInstanceOf(InvalidTargetException.class);
    }

    @Test
    void normalizesHostAndDefaultPortWithoutChangingEscapedPathOrQuery() {
        assertThat(policy.validate(" HTTPS://EXAMPLE.COM:443/A%2Fb?q=x%26y ").toString())
                .isEqualTo("https://example.com/A%2Fb?q=x%26y");
        assertThat(policy.validate("http://example.com").toString()).isEqualTo("http://example.com/");
    }

    @ParameterizedTest
    @ValueSource(strings = {"", " ", "example.com", "ftp://example.com", "file:///etc/passwd",
            "https://user:password@example.com", "https://example.com#fragment",
            "https://example.com:8443", "http://example.com:443", "https://example.com.evil.test",
            "https://sub.example.com", "https://example.com@127.0.0.1", "http://localhost",
            "http://127.0.0.1", "http://[::1]", "http://169.254.169.254", "http://10.0.0.1",
            "https://example.com\\@evil.test", "https://example.com/%ZZ", "https://EXAMPLE.COM./"})
    void rejectsInvalidOrUnapprovedTargets(String url) {
        assertThatThrownBy(() -> policy.validate(url)).isInstanceOf(InvalidTargetException.class);
    }

    @Test
    void rejectsNullAndExcessiveLength() {
        assertThatThrownBy(() -> policy.validate(null)).isInstanceOf(InvalidTargetException.class);
        assertThatThrownBy(() -> policy.validate("https://example.com/" + "a".repeat(2048)))
                .isInstanceOf(InvalidTargetException.class);
    }

    @Test
    void emptyAllowlistFailsClosed() {
        var closedPolicy = new TargetUrlPolicy(new MonitorProperties(Set.of(), null, null));
        assertThatThrownBy(() -> closedPolicy.validate("https://example.com"))
                .isInstanceOf(InvalidTargetException.class);
    }

    @Test
    void canonicalizesUnicodePathsAndAppliesTheLimitAfterEncoding() {
        assertThat(policy.validate("https://example.com/שלום").toString())
                .isEqualTo("https://example.com/%D7%A9%D7%9C%D7%95%D7%9D");
        assertThatThrownBy(() -> policy.validate("https://example.com/" + "א".repeat(400)))
                .isInstanceOf(InvalidTargetException.class);
    }
}
