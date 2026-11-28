package io.ramio.check;

import java.net.UnknownHostException;

public class BlockedTargetException extends UnknownHostException {
    public BlockedTargetException() {
        super("The target does not resolve exclusively to approved public addresses.");
    }
}
