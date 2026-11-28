package io.ramio.audit;

import java.nio.file.*;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import static org.assertj.core.api.Assertions.*;

class BrowserRuntimeTests {
    @TempDir Path root;
    Path portable()throws Exception{Path file=root.resolve(".tools/node24/fixture/node.exe");Files.createDirectories(file.getParent());Files.writeString(file,"");return file;}
    @Test void explicitProjectRootMustContainWorker()throws Exception{
        Path worker=root.resolve("frontend/scripts/browser-audit-worker.mjs");Files.createDirectories(worker.getParent());Files.writeString(worker,"");
        assertThat(BrowserRuntime.root(root.toString())).isEqualTo(root);
    }
    @Test void missingWorkerFailsClearly(){assertThatThrownBy(()->BrowserRuntime.root(root.toString())).isInstanceOf(IllegalStateException.class);}
    @Test void windowsUsesExistingPortableExecutable()throws Exception{Path executable=portable();assertThat(BrowserRuntime.node(root,"Windows 11",null)).isEqualTo(executable.toString());}
    @Test void linuxDoesNotRunAWindowsBinary()throws Exception{portable();assertThat(BrowserRuntime.node(root,"Linux",null)).isEqualTo("node");}
    @Test void darwinIsNotMistakenForWindows()throws Exception{portable();assertThat(BrowserRuntime.node(root,"Darwin",null)).isEqualTo("node");}
    @Test void explicitTrustedRuntimeTakesPrecedence()throws Exception{portable();assertThat(BrowserRuntime.node(root,"Windows 11","/configured/node")).isEqualTo("/configured/node");}
    @Test void missingPortableRuntimeFallsBackToPath()throws Exception{assertThat(BrowserRuntime.node(root,"Windows 11",null)).isEqualTo("node");}
}
