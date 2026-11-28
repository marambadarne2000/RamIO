package io.ramio.audit;

import java.sql.Connection;
import java.sql.SQLException;
import javax.sql.DataSource;
import org.springframework.stereotype.Component;

/** Session lease shared by every app instance using this database; released even after process failure. */
@Component
public class AuditJobLock {
    private static final long KEY = 353282804048L;
    private final DataSource source;
    public AuditJobLock(DataSource source) { this.source = source; }

    public Lease tryAcquire() {
        Connection connection = null;
        try {
            connection = source.getConnection();
            try (var statement = connection.prepareStatement("SELECT pg_try_advisory_lock(?)")) {
                statement.setLong(1, KEY);
                try (var rows = statement.executeQuery()) {
                    if (rows.next() && rows.getBoolean(1)) return new Lease(connection);
                }
            }
            connection.close();
            return null;
        } catch (SQLException error) {
            if (connection != null) {
                // A lost reply can leave an uncertain session lock; discard that physical connection.
                try { connection.abort(Runnable::run); } catch(SQLException ignored) { }
                try { connection.close(); } catch (SQLException ignored) { }
            }
            throw new org.springframework.jdbc.CannotGetJdbcConnectionException("Cannot acquire audit lease", error);
        }
    }

    public static final class Lease implements AutoCloseable {
        private final Connection connection;
        private boolean closed;
        private Lease(Connection connection) { this.connection = connection; }
        @Override public synchronized void close() {
            if (closed) return;
            closed = true;
            try (var statement = connection.prepareStatement("SELECT pg_advisory_unlock(?)")) {
                statement.setLong(1, KEY);
                statement.execute();
            } catch (SQLException error) {
                // Never return a connection with an uncertain session lock to the pool.
                try { connection.abort(Runnable::run); } catch (SQLException ignored) { }
            } finally { try { connection.close(); } catch (SQLException ignored) { } }
        }
    }
}
