package io.ramio.storage;

import java.util.List;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

public interface CheckResultRepository extends JpaRepository<StoredCheckResult, Long> {
    List<StoredCheckResult> findByWebsiteIdOrderByCheckedAtDescIdDesc(Long websiteId, Pageable page);
    long countByWebsiteId(Long websiteId);

    StoredCheckResult findFirstByWebsiteIdOrderByCheckedAtDescIdDesc(Long websiteId);

    @Query(value = "SELECT DISTINCT ON (website_id) * FROM check_results WHERE website_id IN (:websiteIds) ORDER BY website_id, checked_at DESC, id DESC", nativeQuery = true)
    List<StoredCheckResult> findLatestForWebsites(@Param("websiteIds") List<Long> websiteIds);

    @Modifying
    @Query("delete from StoredCheckResult result where result.website.id = :websiteId")
    int deleteHistory(@Param("websiteId") Long websiteId);
}
