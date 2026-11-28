# Browser isolation profile

`seccomp_profile.json` is vendored from the official Playwright Docker profile:
https://github.com/microsoft/playwright/blob/main/utils/docker/seccomp_profile.json

Retrieved 2026-11-20. Upstream license is retained in `LICENSE.playwright`.

Local modification: the initial user-namespace allow rule also permits `chroot`.
With all container capabilities dropped, Chromium needs that syscall for its
chroot inside its own user namespace. This does not grant a container capability.
The browser runs as `pwuser`, with Chromium sandbox enabled, no-new-privileges,
a read-only application filesystem, bounded temporary storage and a dead outbound
proxy; permitted HTTP requests still pass through the pinned-DNS Java bridge.

The profile is stored in the repository. Builds do not download a changing profile.
