package io.ramio.check;

public class MonitoringBusyException extends RuntimeException {
    public MonitoringBusyException() {
        super("All monitoring slots are busy. Try again shortly.");
    }
}
