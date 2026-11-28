# syntax=docker/dockerfile:1
FROM node:24-bookworm-slim AS frontend-build
WORKDIR /build/frontend
COPY frontend/package.json frontend/package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY frontend/ ./
RUN npm run build

FROM eclipse-temurin:21-jdk-noble AS backend-build
WORKDIR /build/backend
COPY backend/ ./
RUN chmod +x mvnw && ./mvnw --batch-mode --no-transfer-progress -DskipTests package

FROM eclipse-temurin:21-jre-noble AS java-runtime

FROM mcr.microsoft.com/playwright:v1.65.1-noble AS backend
COPY --from=java-runtime /opt/java/openjdk /opt/java/openjdk
COPY --from=frontend-build /usr/local/bin/node /usr/local/bin/node
ENV JAVA_HOME=/opt/java/openjdk \
    PATH=/opt/java/openjdk/bin:$PATH \
    RAMIO_APP_ROOT=/app \
    RAMIO_NODE_EXECUTABLE=/usr/local/bin/node \
    RAMIO_BROWSER_CHANNEL=chromium \
    RAMIO_BROWSER_SANDBOX=true \
    SERVER_ADDRESS=0.0.0.0 \
    HOME=/tmp
WORKDIR /app/backend
COPY --from=backend-build /build/backend/target/ramio-0.0.1-SNAPSHOT.jar ./app.jar
COPY --from=frontend-build /build/frontend/node_modules/playwright /app/frontend/node_modules/playwright
COPY --from=frontend-build /build/frontend/node_modules/playwright-core /app/frontend/node_modules/playwright-core
COPY --from=frontend-build /build/frontend/node_modules/@babel /app/frontend/node_modules/@babel
COPY frontend/scripts/ /app/frontend/scripts/
RUN mkdir -p /app/.tools && chown pwuser:pwuser /app/.tools && java -version && node --version
USER pwuser
EXPOSE 8080
HEALTHCHECK --interval=20s --timeout=5s --start-period=45s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:8080/api/readiness',{signal:AbortSignal.timeout(3500)}).then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
ENTRYPOINT ["java", "-XX:MaxRAMPercentage=55", "-jar", "app.jar"]

FROM backend AS checks
HEALTHCHECK NONE
USER root
ENV HOME=/home/pwuser
COPY --from=backend-build /opt/java/openjdk /opt/java/openjdk
COPY --from=backend-build /root/.m2 /home/pwuser/.m2
COPY backend/ /app/backend/
COPY frontend/src/ /app/frontend/src/
RUN chmod +x /app/backend/mvnw && chown -R pwuser:pwuser /app/backend /home/pwuser/.m2
USER pwuser
ENTRYPOINT ["bash", "/app/frontend/scripts/check-container.sh"]

FROM nginxinc/nginx-unprivileged:1.30-alpine AS frontend
COPY docker/nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=frontend-build /build/frontend/dist /usr/share/nginx/html
EXPOSE 8080
HEALTHCHECK --interval=20s --timeout=3s --start-period=5s --retries=3 \
  CMD wget -q -O /dev/null http://127.0.0.1:8080/healthz || exit 1
