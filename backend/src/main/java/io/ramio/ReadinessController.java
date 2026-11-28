package io.ramio;

import java.util.Map;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;

@RestController
public class ReadinessController {
    private final JdbcTemplate jdbc;
    public ReadinessController(JdbcTemplate jdbc){this.jdbc=jdbc;}
    @GetMapping("/api/readiness")
    public ResponseEntity<Map<String,String>> ready(){
        try {
            if(!Integer.valueOf(1).equals(jdbc.queryForObject("SELECT 1",Integer.class)))return ResponseEntity.status(503).body(Map.of("status","NOT_READY"));
            return ResponseEntity.ok(Map.of("status","READY"));
        }catch(org.springframework.dao.DataAccessException failure){return ResponseEntity.status(503).body(Map.of("status","NOT_READY"));}
    }
}
