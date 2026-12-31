use std::fs;

use zed_extension_api::{
    self as zed, serde_json, settings::LspSettings, LanguageServerId,
    LanguageServerInstallationStatus,
};

const PACKAGE: &str = "@aurelwallet/helltext-language-server";
const SERVER: &str = "node_modules/@aurelwallet/helltext-language-server/dist/server.js";
// The server in a checkout of this repository, once `pnpm build` has run.
// Zed only reads files it indexes, and dist is ignored, so the package.json
// says it's there.
const IN_REPO: &str = "packages/language-server";

// Only this repository's own language server, not any project's file at
// that path.
fn is_this_repo(worktree: &zed::Worktree) -> bool {
    worktree
        .read_text_file(&format!("{IN_REPO}/package.json"))
        .ok()
        .and_then(|text| serde_json::from_str::<serde_json::Value>(&text).ok())
        .is_some_and(|json| json["name"] == PACKAGE)
}

struct HellText {
    installed: bool,
}

impl HellText {
    // The server from npm, in the extension's own folder, updated when a new
    // version is out.
    fn from_npm(&mut self, id: &LanguageServerId) -> zed::Result<String> {
        let exists = fs::metadata(SERVER).is_ok_and(|file| file.is_file());
        if self.installed && exists {
            return Ok(SERVER.into());
        }
        zed::set_language_server_installation_status(
            id,
            &LanguageServerInstallationStatus::CheckingForUpdate,
        );
        let latest = zed::npm_package_latest_version(PACKAGE);
        match latest {
            Ok(latest)
                if zed::npm_package_installed_version(PACKAGE)?.as_deref() != Some(&latest) =>
            {
                zed::set_language_server_installation_status(
                    id,
                    &LanguageServerInstallationStatus::Downloading,
                );
                if let Err(error) = zed::npm_install_package(PACKAGE, &latest) {
                    if !exists {
                        return Err(error);
                    }
                }
            }
            Err(error) if !exists => return Err(error),
            _ => {}
        }
        self.installed = true;
        Ok(SERVER.into())
    }
}

impl zed::Extension for HellText {
    fn new() -> Self {
        HellText { installed: false }
    }

    fn language_server_command(
        &mut self,
        id: &LanguageServerId,
        worktree: &zed::Worktree,
    ) -> zed::Result<zed::Command> {
        let binary = LspSettings::for_worktree(id.as_ref(), worktree)?.binary;
        let (path, mut args) = match binary {
            Some(zed::settings::CommandSettings {
                path: Some(path),
                arguments,
                ..
            }) => (path, arguments.unwrap_or_default()),
            _ if is_this_repo(worktree) => (
                format!("{}/{IN_REPO}/dist/server.js", worktree.root_path()),
                Vec::new(),
            ),
            _ => {
                let server = self.from_npm(id)?;
                let full = std::env::current_dir()
                    .map_err(|error| error.to_string())?
                    .join(server);
                (full.to_string_lossy().into_owned(), Vec::new())
            }
        };
        if !path.ends_with(".js") {
            return Ok(zed::Command {
                command: path,
                args,
                env: Vec::new(),
            });
        }
        args.insert(0, path);
        args.push("--stdio".into());
        Ok(zed::Command {
            command: zed::node_binary_path()?,
            args,
            env: Vec::new(),
        })
    }

    fn language_server_workspace_configuration(
        &mut self,
        id: &LanguageServerId,
        worktree: &zed::Worktree,
    ) -> zed::Result<Option<serde_json::Value>> {
        let settings = LspSettings::for_worktree(id.as_ref(), worktree)?.settings;
        Ok(Some(
            serde_json::json!({ "helltext": settings.unwrap_or_default() }),
        ))
    }
}

zed::register_extension!(HellText);
