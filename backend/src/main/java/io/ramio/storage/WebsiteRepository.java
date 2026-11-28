package io.ramio.storage;

import java.util.Optional;
import java.util.List;
import org.springframework.data.jpa.repository.JpaRepository;

public interface WebsiteRepository extends JpaRepository<Website, Long> {
    Optional<Website> findByUrl(String url);
    List<Website> findAllByOrderByIdAsc();

}
