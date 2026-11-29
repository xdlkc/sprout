use anxinya_harness::{App, Result, agent, evolution, mcp, memory, providers, server, skills};
use clap::{Parser, Subcommand};
use serde_json::{Value, json};
use std::{net::SocketAddr, path::PathBuf, process::ExitCode};

#[derive(Parser)]
#[command(
    name = "anxinya-harness",
    version,
    about = "安心芽 · local care journal agent"
)]
struct Cli {
    #[arg(
        long,
        global = true,
        default_value = ".anxinya-harness",
        help = "Private state directory"
    )]
    data_dir: PathBuf,
    #[command(subcommand)]
    command: Cmd,
}
#[derive(Subcommand)]
enum Cmd {
    /// Run the HTTP API and operator console.
    Serve {
        #[arg(long, default_value = "127.0.0.1:4399")]
        bind: SocketAddr,
    },
    /// Ask the agent, optionally attaching local images or HTTP URLs.
    Ask {
        prompt: String,
        #[arg(long)]
        provider: Option<String>,
        #[arg(long)]
        model: Option<String>,
        #[arg(long)]
        image: Vec<String>,
        #[arg(long)]
        session_id: Option<String>,
    },
    Providers {
        #[command(subcommand)]
        action: Option<ProviderCmd>,
    },
    Skills {
        #[command(subcommand)]
        action: Option<SkillCmd>,
    },
    Memory {
        #[command(subcommand)]
        action: Option<MemoryCmd>,
    },
    Evolve {
        #[command(subcommand)]
        action: Option<EvolveCmd>,
    },
    /// Serve the read-only journal tools and prompt over newline-delimited JSON-RPC.
    McpServe,
}
#[derive(Subcommand)]
enum ProviderCmd {
    List,
    Sync,
    Ping {
        #[arg(long)]
        provider: Option<String>,
        #[arg(long)]
        model: Option<String>,
    },
}
#[derive(Subcommand)]
enum SkillCmd {
    List,
    View { name: String },
}
#[derive(Subcommand)]
enum MemoryCmd {
    Show,
    Search { query: String },
}
#[derive(Subcommand)]
enum EvolveCmd {
    List,
    Reflect {
        #[arg(long)]
        session_id: Option<String>,
    },
    Rollback {
        id: i64,
    },
}
async fn run(cli: Cli) -> Result<()> {
    let app = App::open(cli.data_dir)?;
    let mut output: Value = match cli.command {
        Cmd::Serve { bind } => return server::serve(app, bind).await,
        Cmd::McpServe => return mcp::serve(&app).await,
        Cmd::Ask {
            prompt,
            provider,
            model,
            image,
            session_id,
        } => {
            let images = image
                .iter()
                .map(|s| agent::Image::from_arg(s))
                .collect::<Result<_>>()?;
            agent::chat(
                &app,
                agent::Chat {
                    message: prompt,
                    provider,
                    model,
                    session_id,
                    images,
                    ..Default::default()
                },
                None,
            )
            .await?
        }
        Cmd::Providers { action } => match action.unwrap_or(ProviderCmd::List) {
            ProviderCmd::List => providers::list(&app).await?,
            ProviderCmd::Sync => providers::sync(&app).await?,
            ProviderCmd::Ping { provider, model } => {
                providers::ping(&app, provider.as_deref(), model.as_deref()).await?
            }
        },
        Cmd::Skills { action } => match action.unwrap_or(SkillCmd::List) {
            SkillCmd::List => json!(skills::list(&app)?),
            SkillCmd::View { name } => {
                print!(
                    "{}",
                    anxinya_harness::secrets::redact(
                        &skills::view(&app, &name)?,
                        &providers::load(&app)?.secrets()
                    )
                );
                return Ok(());
            }
        },
        Cmd::Memory { action } => match action.unwrap_or(MemoryCmd::Show) {
            MemoryCmd::Show => memory::show(&app)?,
            MemoryCmd::Search { query } => memory::search(&app, &query, 10)?,
        },
        Cmd::Evolve { action } => match action.unwrap_or(EvolveCmd::List) {
            EvolveCmd::List => evolution::list(&app)?,
            EvolveCmd::Reflect { session_id } => {
                evolution::reflect(&app, session_id.as_deref(), true, None).await?
            }
            EvolveCmd::Rollback { id } => evolution::rollback(&app, id)?,
        },
    };
    anxinya_harness::secrets::scrub(&mut output, &providers::load(&app)?.secrets());
    println!("{}", serde_json::to_string_pretty(&output)?);
    Ok(())
}
#[tokio::main]
async fn main() -> ExitCode {
    match run(Cli::parse()).await {
        Ok(()) => ExitCode::SUCCESS,
        Err(e) => {
            eprintln!("{e}");
            ExitCode::FAILURE
        }
    }
}
