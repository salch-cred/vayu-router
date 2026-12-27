FROM rust:1.82-slim AS builder
WORKDIR /app
COPY Cargo.toml ./
COPY src ./src
RUN cargo build --release

FROM debian:bookworm-slim
WORKDIR /app
COPY --from=builder /app/target/release/vayu-gateway /usr/local/bin/vayu-gateway
ENV PORT=8080
EXPOSE 8080
CMD ["vayu-gateway"]
