use clap::Parser;
use hpfn::{nest::SparrowNester, web};
use std::{net::SocketAddr, path::PathBuf, sync::Arc, thread};
use tokio::net::TcpListener;

#[derive(Parser)]
struct Cli {
    #[arg(long, default_value = "127.0.0.1:8090")]
    bind: SocketAddr,
    #[arg(long, default_value = "web-final")]
    web: PathBuf,
    #[arg(long, default_value = "target/final-state")]
    state: PathBuf,
    #[arg(long,default_value_t=thread::available_parallelism().map_or(1,|n|n.get().saturating_sub(1).max(1)))]
    threads: usize,
}
#[tokio::main]
async fn main() -> std::io::Result<()> {
    let args = Cli::parse();
    let app = web::router(
        args.web,
        args.state,
        args.threads,
        Arc::new(SparrowNester::default()),
    )?;
    let listener = TcpListener::bind(args.bind).await?;
    println!("http://{}", listener.local_addr()?);
    axum::serve(listener, app).await
}
