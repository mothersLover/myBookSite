FROM node:20-alpine AS ui
WORKDIR /ui
COPY frontend/package*.json ./
RUN npm ci
COPY frontend/ .
RUN npm run build

FROM maven:3.9-eclipse-temurin-21-alpine AS build
WORKDIR /build
COPY pom.xml .
RUN --mount=type=cache,target=/root/.m2 mvn -B -q compile
COPY src/ src/
COPY --from=ui /ui/dist/ src/main/resources/static/
RUN --mount=type=cache,target=/root/.m2 mvn -B -q package

FROM eclipse-temurin:21-jre-alpine
RUN apk add --no-cache ffmpeg font-dejavu fontconfig postgresql17-client && mkdir /files /backups && chown 10001:10001 /files /backups
USER 10001:10001
COPY --from=build /build/target/books-1.0.jar /app.jar
ENTRYPOINT ["java","-jar","/app.jar"]
