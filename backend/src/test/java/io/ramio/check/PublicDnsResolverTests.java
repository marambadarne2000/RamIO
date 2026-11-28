package io.ramio.check;

import java.net.InetAddress;
import java.net.UnknownHostException;
import java.util.Set;
import java.util.concurrent.atomic.AtomicInteger;
import org.junit.jupiter.api.Test;
import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

class PublicDnsResolverTests {
    private final MonitorProperties properties = new MonitorProperties(Set.of("monitor.test"), null, null);

    @Test
    void publicModePinsApprovedDnsAndRejectsPrivateOrMixedAnswersOnEveryConnection() throws Exception {
        var calls = new AtomicInteger();
        var resolver = new PublicDnsResolver(new MonitorProperties(Set.of("*"), null, null)) {
            @Override protected InetAddress[] lookup(String host) throws UnknownHostException {
                return switch (calls.getAndIncrement()) {
                    case 0 -> new InetAddress[]{InetAddress.getByName("1.1.1.1")};
                    case 1 -> new InetAddress[]{InetAddress.getByName("127.0.0.1")};
                    default -> new InetAddress[]{InetAddress.getByName("1.1.1.1"), InetAddress.getByName("169.254.169.254")};
                };
            }
        };
        assertThat(resolver.resolve("shop.super-pharm.co.il")).containsExactly(InetAddress.getByName("1.1.1.1"));
        assertThatThrownBy(() -> resolver.resolve("shop.super-pharm.co.il")).isInstanceOf(BlockedTargetException.class);
        assertThatThrownBy(() -> resolver.resolve("any-public-name.com")).isInstanceOf(BlockedTargetException.class);
        assertThat(calls.get()).isEqualTo(3);
    }

    @Test
    void publicModeRejectsLocalNamesBeforeDnsLookup() {
        var resolver = new PublicDnsResolver(new MonitorProperties(Set.of("*"), null, null)) {
            @Override protected InetAddress[] lookup(String host) { throw new AssertionError("Local names must not reach DNS"); }
        };
        assertThatThrownBy(() -> resolver.resolve("metadata.google.internal")).isInstanceOf(BlockedTargetException.class);
    }

    @Test
    void validatesTheExactAddressesReturnedToTheConnectionOperator() throws Exception {
        InetAddress publicIp = InetAddress.getByName("93.184.215.14");
        AtomicInteger lookups = new AtomicInteger();
        var resolver = new PublicDnsResolver(properties) {
            @Override
            protected InetAddress[] lookup(String host) throws UnknownHostException {
                return new InetAddress[]{lookups.getAndIncrement() == 0 ? publicIp : InetAddress.getLoopbackAddress()};
            }
        };
        var pinned = resolver.resolve("monitor.test", 443);
        assertThat(pinned).hasSize(1);
        assertThat(pinned.getFirst().getAddress()).isEqualTo(publicIp);
        assertThat(pinned.getFirst().getPort()).isEqualTo(443);
        assertThat(lookups.get()).isEqualTo(1);
        // A later connection sees a changed DNS answer and rejects it before connecting.
        assertThatThrownBy(() -> resolver.resolve("monitor.test", 443)).isInstanceOf(BlockedTargetException.class);
    }

    @Test
    void rejectsMixedPublicAndPrivateAnswersWithoutFilteringAndContinuing() {
        var resolver = new PublicDnsResolver(properties) {
            @Override
            protected InetAddress[] lookup(String host) throws UnknownHostException {
                return new InetAddress[]{InetAddress.getByName("1.1.1.1"), InetAddress.getByName("10.0.0.1")};
            }
        };
        assertThatThrownBy(() -> resolver.resolve("monitor.test")).isInstanceOf(BlockedTargetException.class);
    }

    @Test
    void doesNotResolveUnapprovedNames() {
        var resolver = new PublicDnsResolver(properties) {
            @Override
            protected InetAddress[] lookup(String host) { throw new AssertionError("Must not look up unapproved names"); }
        };
        assertThatThrownBy(() -> resolver.resolve("unapproved.test")).isInstanceOf(BlockedTargetException.class);
    }

    @Test
    void preservesUnknownHostAndRejectsEmptyAnswers() {
        var missing = new PublicDnsResolver(properties) {
            @Override
            protected InetAddress[] lookup(String host) throws UnknownHostException { throw new UnknownHostException("missing"); }
        };
        assertThatThrownBy(() -> missing.resolve("monitor.test")).isExactlyInstanceOf(UnknownHostException.class);
        var empty = new PublicDnsResolver(properties) {
            @Override
            protected InetAddress[] lookup(String host) { return new InetAddress[0]; }
        };
        assertThatThrownBy(() -> empty.resolve("monitor.test")).isExactlyInstanceOf(UnknownHostException.class);
    }
}
