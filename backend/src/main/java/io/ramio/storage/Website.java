package io.ramio.storage;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.PreUpdate;
import jakarta.persistence.Table;
import java.time.Instant;

@Entity
@Table(name = "websites")
public class Website {
    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;
    @Column(nullable = false, length = 120)
    private String name;
    @Column(nullable = false, unique = true, length = 2048)
    private String url;
    @Column(nullable = false)
    private boolean paused;
    @Column(name = "target_revision", nullable = false)
    private long targetRevision;
    @Column(name = "created_at", nullable = false, updatable = false)
    private Instant createdAt;
    @Column(name = "updated_at", nullable = false)
    private Instant updatedAt;

    protected Website() {}

    public Website(String name, String url) {
        this.name = name;
        this.url = url;
        this.createdAt = Instant.now().truncatedTo(java.time.temporal.ChronoUnit.MICROS);
        this.updatedAt = createdAt;
    }

    @PreUpdate
    void updated() { updatedAt = Instant.now().truncatedTo(java.time.temporal.ChronoUnit.MICROS); }

    public void rename(String name) { this.name = name; }
    public void setPaused(boolean paused) { this.paused = paused; }
    public void changeTarget(String url) {
        if (!this.url.equals(url)) {
            this.url = url;
            this.targetRevision++;
        }
    }

    public Long getId() { return id; }
    public String getName() { return name; }
    public String getUrl() { return url; }
    public boolean isPaused() { return paused; }
    public long getTargetRevision() { return targetRevision; }
    public Instant getCreatedAt() { return createdAt; }
    public Instant getUpdatedAt() { return updatedAt; }
}
