FROM rust:1-slim-bookworm AS builder
RUN apt-get update && apt-get install -y --no-install-recommends gcc libc6-dev && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY Cargo.toml Cargo.lock ./
COPY src ./src
COPY skills ./skills
COPY data ./data
RUN cargo build --release --locked --bin anxinya-harness

FROM debian:bookworm-slim
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates && rm -rf /var/lib/apt/lists/*
COPY --from=builder /app/target/release/anxinya-harness /usr/local/bin/anxinya-harness
USER 65532:65532
ENV PORT=9000
EXPOSE 9000
CMD ["anxinya-harness", "serve"]
