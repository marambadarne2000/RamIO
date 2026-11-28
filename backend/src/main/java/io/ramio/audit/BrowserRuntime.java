package io.ramio.audit;

import java.nio.file.*;
import java.io.IOException;

/** Trusted deployment configuration; no executable or path comes from a scan request. */
final class BrowserRuntime {
    private BrowserRuntime() {}
    static Path root(String configured) {
        Path root=configured==null||configured.isBlank()?Path.of("").toAbsolutePath():Path.of(configured).toAbsolutePath();
        if((configured==null||configured.isBlank())&&!Files.isDirectory(root.resolve("frontend")))root=root.getParent();
        if(root==null||!Files.isRegularFile(root.resolve("frontend/scripts/browser-audit-worker.mjs")))throw new IllegalStateException("Browser worker resources are missing");
        return root.normalize();
    }
    static String node(Path root,String os,String configured) throws IOException {
        if(configured!=null&&!configured.isBlank())return configured;
        Path portable=root.resolve(".tools/node24");
        if(os.toLowerCase(java.util.Locale.ROOT).startsWith("windows")&&Files.isDirectory(portable)){
            try(var paths=Files.list(portable)){
                var executable=paths.filter(Files::isDirectory).map(path->path.resolve("node.exe")).filter(Files::isRegularFile).sorted().findFirst();
                if(executable.isPresent())return executable.get().toString();
            }
        }
        return "node";
    }
}
