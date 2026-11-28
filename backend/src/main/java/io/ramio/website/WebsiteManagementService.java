package io.ramio.website;

import io.ramio.check.TargetUrlPolicy;
import io.ramio.storage.CheckResultRepository;
import io.ramio.storage.Website;
import io.ramio.storage.WebsiteRepository;
import java.util.List;
import java.time.Clock;
import java.util.Map;
import java.util.stream.Collectors;
import org.springframework.transaction.annotation.Isolation;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
public class WebsiteManagementService {
    public static final int MAX_WEBSITES = 10;
    private final WebsiteRepository websites;
    private final CheckResultRepository results;
    private final WebsiteCatalogLock lock;
    private final TargetUrlPolicy targets;
    private final Clock clock;

    public WebsiteManagementService(WebsiteRepository websites, CheckResultRepository results,
                                    WebsiteCatalogLock lock, TargetUrlPolicy targets, Clock clock) {
        this.websites = websites;
        this.results = results;
        this.lock = lock;
        this.targets = targets;
        this.clock = clock;
    }

    @Transactional(timeout = 5)
    public WebsiteView create(String name, String url) {
        String validName = name(name);
        String canonicalUrl = targets.validate(url).toString();
        lock.acquire();
        if (websites.findByUrl(canonicalUrl).isPresent()) throw duplicate();
        requireCapacity(websites.count());
        return WebsiteView.from(websites.saveAndFlush(new Website(validName, canonicalUrl)));
    }

    @Transactional(readOnly = true, timeout = 5, isolation = Isolation.REPEATABLE_READ)
    public List<WebsiteView> list() {
        var all = websites.findAllByOrderByIdAsc();
        if (all.isEmpty()) return List.of();
        var now = clock.instant();
        Map<Long, io.ramio.storage.StoredCheckResult> latest = results.findLatestForWebsites(
                all.stream().map(Website::getId).toList()).stream().collect(Collectors.toMap(
                        result -> result.getWebsite().getId(), result -> result));
        return all.stream().map(website -> WebsiteView.from(website, latest.get(website.getId()), now)).toList();
    }

    @Transactional(readOnly = true, timeout = 5, isolation = Isolation.REPEATABLE_READ)
    public WebsiteView get(Long id) { return view(find(id)); }

    @Transactional(readOnly = true, timeout = 5)
    public WebsiteSnapshot snapshot(Long id) { return WebsiteSnapshot.from(find(id)); }

    @Transactional(timeout = 5)
    public WebsiteView patch(Long id, Patch patch) {
        String validName = patch.name() == null ? null : name(patch.name());
        String canonicalUrl = patch.url() == null ? null : targets.validate(patch.url()).toString();
        lock.acquire();
        Website website = find(id);
        if (canonicalUrl != null && !canonicalUrl.equals(website.getUrl())) {
            if (websites.findByUrl(canonicalUrl).isPresent()) throw duplicate();
            if (!patch.confirmHistoryReset()) {
                throw WebsiteProblemException.conflict("HISTORY_RESET_REQUIRED",
                        "Changing the URL clears its history. Send confirmHistoryReset=true to continue.");
            }
            results.deleteHistory(id);
            website.changeTarget(canonicalUrl);
        }
        if (validName != null) website.rename(validName);
        if (patch.paused() != null) website.setPaused(patch.paused());
        websites.flush();
        return view(website);
    }

    @Transactional(timeout = 5)
    public void delete(Long id) {
        lock.acquire();
        websites.delete(find(id));
        websites.flush();
    }

    public static void requireCapacity(long count) {
        if (count >= MAX_WEBSITES) {
            throw WebsiteProblemException.conflict("WEBSITE_LIMIT", "At most 10 websites can be monitored, including paused websites.");
        }
    }

    private Website find(Long id) {
        if (id == null || id <= 0) throw WebsiteProblemException.invalid("Website id must be a positive integer.");
        return websites.findById(id).orElseThrow(WebsiteProblemException::notFound);
    }

    private WebsiteView view(Website website) {
        return WebsiteView.from(website, results.findFirstByWebsiteIdOrderByCheckedAtDescIdDesc(website.getId()), clock.instant());
    }

    private static String name(String value) {
        if (value == null || value.strip().isBlank() || value.length() > 120
                || value.codePoints().anyMatch(Character::isISOControl)) {
            throw WebsiteProblemException.invalid("Name must contain 1–120 characters without control characters.");
        }
        return value.strip();
    }

    private static WebsiteProblemException duplicate() {
        return WebsiteProblemException.conflict("DUPLICATE_URL", "A website with this URL already exists.");
    }

    public record Patch(String name, String url, Boolean paused, boolean confirmHistoryReset) {}
}
