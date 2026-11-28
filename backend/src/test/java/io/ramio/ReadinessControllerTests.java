package io.ramio;

import org.junit.jupiter.api.Test;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.dao.DataAccessResourceFailureException;
import static org.mockito.Mockito.*;
import static org.assertj.core.api.Assertions.*;

class ReadinessControllerTests {
    @Test void healthyDatabaseIsReady(){var jdbc=mock(JdbcTemplate.class);when(jdbc.queryForObject("SELECT 1",Integer.class)).thenReturn(1);assertThat(new ReadinessController(jdbc).ready().getStatusCode().value()).isEqualTo(200);}
    @Test void brokenDatabaseReturns503WithoutInternalDiagnostics(){var jdbc=mock(JdbcTemplate.class);when(jdbc.queryForObject("SELECT 1",Integer.class)).thenThrow(new DataAccessResourceFailureException("private diagnostic"));var response=new ReadinessController(jdbc).ready();assertThat(response.getStatusCode().value()).isEqualTo(503);assertThat(response.getBody()).containsEntry("status","NOT_READY").doesNotContainValue("private diagnostic");}
    @Test void unexpectedProbeResultIsNotReady(){var jdbc=mock(JdbcTemplate.class);when(jdbc.queryForObject("SELECT 1",Integer.class)).thenReturn(null);assertThat(new ReadinessController(jdbc).ready().getStatusCode().value()).isEqualTo(503);}
}
