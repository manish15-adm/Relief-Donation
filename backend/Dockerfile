# Stage 1: compile and test with Maven (Java 25)
FROM maven:3.9-eclipse-temurin-25 AS build
WORKDIR /build
COPY pom.xml .
RUN mvn -q -B dependency:go-offline || true
COPY src ./src
# "package" also runs the unit tests; a failing test stops the deploy.
RUN mvn -q -B package

# Stage 2: small runtime image
FROM eclipse-temurin:25-jre
WORKDIR /app
RUN useradd -m appuser
COPY --from=build /build/target/uc61-backend-1.0.0.jar app.jar
USER appuser
EXPOSE 8080
HEALTHCHECK --interval=15s --timeout=5s --start-period=90s --retries=5 \
  CMD bash -c 'exec 3<>/dev/tcp/127.0.0.1/8080 && printf "GET /api/health HTTP/1.0\r\nHost: localhost\r\n\r\n" >&3 && head -1 <&3 | grep -q " 200"' || exit 1
ENV TZ=Asia/Kolkata
ENTRYPOINT ["java", "-Duser.timezone=Asia/Kolkata", "-jar", "app.jar"]
