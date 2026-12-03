use anxinya_harness::{
    App, Error, Result,
    agent::{self, Chat, Playground},
    mcp, memory,
    platform::Platform,
    providers, server, speech,
};
use clap::{Parser, Subcommand};
use serde_json::{Value, json};
use std::{net::SocketAddr, path::PathBuf, process::ExitCode};

#[derive(Parser)]
#[command(
    name = "anxinya-harness",
    version,
    about = "安心芽 · CloudBase care journal agent"
)]
struct Cli {
    /// Explicit offline JSON store for local development.
    #[arg(long, global = true)]
    data_dir: Option<PathBuf>,
    #[command(subcommand)]
    command: Cmd,
}
#[derive(Subcommand)]
enum Cmd {
    /// Run the CloudRun HTTP service and operator console.
    Serve {
        #[arg(long)]
        bind: Option<SocketAddr>,
    },
    /// Ask the offline agent with optional photos.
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
    /// Serve read-only journal tools over newline-delimited JSON-RPC in offline mode.
    McpServe,
}
#[derive(Subcommand)]
enum ProviderCmd {
    List,
    Ping {
        #[arg(long)]
        provider: Option<String>,
        #[arg(long)]
        model: Option<String>,
    },
    Voices,
    TtsCheck {
        #[arg(long)]
        model: Option<String>,
        #[arg(long)]
        voice: Option<String>,
        #[arg(long)]
        speed: Option<f64>,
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
        session_id: String,
    },
    Rollback {
        id: i64,
    },
}
async fn run(cli: Cli) -> Result<()> {
    let app = App::from_env(cli.data_dir)?;
    let mut output: Value = match cli.command {
        Cmd::Serve { bind } => {
            let bind = match bind {
                Some(b) => b,
                None => {
                    let port = std::env::var("PORT")
                        .unwrap_or_else(|_| "9000".into())
                        .parse::<u16>()
                        .map_err(|_| Error::bad("Invalid PORT"))?;
                    SocketAddr::from(([0, 0, 0, 0], port))
                }
            };
            return server::serve(app, bind).await;
        }
        Cmd::McpServe => {
            app.offline_family()?;
            return mcp::serve(&app).await;
        }
        Cmd::Providers { action } => match action.unwrap_or(ProviderCmd::List) {
            ProviderCmd::List => Platform::load(&app).await?.config.public(),
            ProviderCmd::Ping { provider, model } => {
                providers::ping(&app, provider.as_deref(), model.as_deref()).await?
            }
            ProviderCmd::Voices => speech::list_voices(&app).await?,
            ProviderCmd::TtsCheck {
                model,
                voice,
                speed,
            } => speech::tts_check(&app, model.as_deref(), voice.as_deref(), speed).await?,
        },
        Cmd::Skills { action } => {
            let platform = Platform::load(&app).await?;
            match action.unwrap_or(SkillCmd::List) {
                SkillCmd::List => json!(platform.index()?),
                SkillCmd::View { name } => {
                    print!(
                        "{}",
                        anxinya_harness::secrets::redact(
                            platform.view(&name)?,
                            &platform.secrets(&app)
                        )
                    );
                    return Ok(());
                }
            }
        }
        Cmd::Memory { action } => {
            let f = app.offline_family()?;
            match action.unwrap_or(MemoryCmd::Show) {
                MemoryCmd::Show => memory::show(&f).await?,
                MemoryCmd::Search { query } => memory::search(&f, &query, 10).await?,
            }
        }
        Cmd::Evolve { action } => {
            let f = app.offline_family()?;
            match action.unwrap_or(EvolveCmd::List) {
                EvolveCmd::List => f.rpc("listEvolution", json!({})).await?,
                EvolveCmd::Rollback { id } => f.rpc("rollbackEvolution", json!({"id":id})).await?,
                EvolveCmd::Reflect { session_id } => {
                    let p = Platform::load(&app).await?;
                    let ctx = f.context(&session_id).await?;
                    anxinya_harness::evolution::reflect(
                        &f,
                        &session_id,
                        ctx["turns"]
                            .as_array()
                            .ok_or_else(|| Error::bad("Invalid stored turns"))?,
                        &p.config.route(None, None)?,
                        &p.secrets(&app),
                        None,
                    )
                    .await?
                }
            }
        }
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
            let q = Playground {
                chat: Chat {
                    message: prompt,
                    session_id,
                    images,
                    provider,
                    model,
                    ..Default::default()
                },
                ..Default::default()
            };
            agent::chat(agent::prepare(app.offline_family()?, q).await?, None).await?
        }
    };
    anxinya_harness::secrets::scrub(&mut output, &Platform::load(&app).await?.secrets(&app));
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
