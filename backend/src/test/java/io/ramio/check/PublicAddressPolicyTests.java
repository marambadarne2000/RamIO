package io.ramio.check;

import java.net.InetAddress;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import static org.assertj.core.api.Assertions.assertThat;

class PublicAddressPolicyTests {
    @ParameterizedTest
    @ValueSource(strings = {"0.0.0.0", "0.1.2.3", "10.0.0.1", "127.0.0.1", "127.255.255.255",
            "100.64.0.1", "100.127.255.255", "169.254.169.254", "172.16.0.1", "172.31.255.255",
            "192.168.1.1", "192.0.0.1", "192.0.2.1", "192.88.99.1", "198.18.0.1", "198.19.255.255",
            "198.51.100.1", "203.0.113.1", "224.0.0.1", "239.255.255.255", "240.0.0.1", "255.255.255.255",
            "::", "::1", "fe80::1", "fc00::1", "fd00::1", "ff02::1", "::ffff:127.0.0.1",
            "::ffff:169.254.169.254", "64:ff9b::a9fe:a9fe", "64:ff9b:1::1", "2001::1", "2001:2::1",
            "2001:db8::1", "2002:7f00:1::1", "3fff:1::1"})
    void blocksNonPublicAndSpecialUseAddresses(String ip) throws Exception {
        assertThat(PublicAddressPolicy.isPublic(InetAddress.getByName(ip))).isFalse();
    }

    @ParameterizedTest
    @ValueSource(strings = {"1.1.1.1", "8.8.8.8", "93.184.215.14", "100.63.255.255", "100.128.0.1",
            "172.15.255.255", "172.32.0.1", "2001:4860:4860::8888", "2606:4700:4700::1111"})
    void acceptsOrdinaryPublicUnicastAddresses(String ip) throws Exception {
        assertThat(PublicAddressPolicy.isPublic(InetAddress.getByName(ip))).isTrue();
    }
}
