# mxl-meter-dashboard: the server (Rust) and the page (web/, plain JavaScript, no build step).
#   docker build -t mxl-meter-dashboard .
FROM rust:1-trixie AS builder
WORKDIR /build
COPY Cargo.toml Cargo.lock ./
COPY src src
RUN cargo build --release

FROM debian:trixie-slim
RUN apt-get update && apt-get install -y --no-install-recommends dumb-init ca-certificates \
 && rm -rf /var/lib/apt/lists/* && useradd -m dash
COPY --from=builder /build/target/release/mxl-meter-dashboard /usr/local/bin/
COPY web /app/web
ENV DASH_WEB=/app/web DASH_DATA=/data
USER dash
EXPOSE 5310
ENTRYPOINT ["/usr/bin/dumb-init", "--", "mxl-meter-dashboard"]
