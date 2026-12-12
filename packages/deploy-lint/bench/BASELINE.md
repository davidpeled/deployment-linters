# Policy performance baseline (2026-12-12, 11 Kubernetes and Dockerfile rules)

Conftest 0.71.1 (OPA 1.21.1), Node v22.23.5, 3 timed runs per case after one warm-up, medians, on a Linux x64
cloud container. Each workload is a Deployment with two containers (one excepted for `image-digest`) and its
Service, so every rule and the exception parsing run. About 140 ms of each run is Conftest starting and
compiling the policies; a trivial policy takes about 1.4 s on the 1,000-workload file, so most of the time is
Conftest's per-document overhead, not the rules. CI fails above 1,000 ms per 100 workloads
(`--budget 1000`). Re-run with `npm run bench` and compare.

| Case                     | Workloads | Conftest (ms) | ms / 100 workloads |
| ------------------------ | --------: | ------------: | -----------------: |
| generated 100 workloads  |       100 |           340 |              339.9 |
| generated 1000 workloads |      1000 |          3101 |              310.1 |
| generated 5000 workloads |      5000 |         19346 |              386.9 |
