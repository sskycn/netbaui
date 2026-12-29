//! Local verification host for the packaged Fleetdesk web project.
mod website;

use bytes::Bytes;
use netbaserver::*;
use std::sync::Arc;

struct ShiftFixture;
impl Module for ShiftFixture {
    fn metadata(&self) -> Metadata {
        Metadata {
            name: "fixture",
            version: "1",
        }
    }

    fn protocols(&self) -> &[Protocol] {
        &[Protocol::Http]
    }

    fn validate(&self, instance: &Instance, config: &[u8]) -> Result<usize> {
        website::Website.validate(instance, config)
    }

    fn create(&self, _: &InstanceContext) -> Result<Arc<dyn Application>> {
        Ok(Arc::new(Self))
    }
}

impl Application for ShiftFixture {
    fn http(&self, _: InstanceContext, _: Peer, request: HttpRequest) -> Job<'_, HttpResponse> {
        Box::pin(async move {
            let body = match (request.method().as_str(), request.uri().path()) {
                ("GET", "/api/shifts/current") => {
                    r#"{"title":"Current shift","note":"NetbaServer test","items":[]}"#
                }
                ("GET", "/api/shifts/8") => {
                    r#"{"title":"Shift 8","note":"Night","items":[{"text":"Check <Pump 8>"}]}"#
                }
                _ => {
                    let mut res = HttpResponse::new(Bytes::new());
                    *res.status_mut() = http::StatusCode::NOT_FOUND;
                    return Ok(res);
                }
            };
            let mut res = HttpResponse::new(Bytes::from_static(body.as_bytes()));
            res.headers_mut().insert(
                "content-type",
                http::HeaderValue::from_static("application/json"),
            );
            Ok(res)
        })
    }
}

fn instance(module: &str) -> Instance {
    Instance {
        id: module.into(),
        module: module.into(),
        endpoints: vec![Endpoint {
            name: "web".into(),
            protocol: Protocol::Http,
            address: ([127, 0, 0, 1], 0).into(),
            tls: None,
        }],
        ..Default::default()
    }
}

fn main() -> Result<()> {
    let mut registry = Registry::default();
    registry.register(website::Website)?;
    registry.register(ShiftFixture)?;
    let config = Config {
        instances: vec![instance("website"), instance("fixture")],
        ..Default::default()
    };
    let host = Host::new(Plan::new(std::path::Path::new("."), config, &registry)?)?;
    host.start_all()?;
    for id in ["website", "fixture"] {
        let address = host.control().status(id)?.addresses["web"];
        println!("http://{address}");
    }
    let mut line = String::new();
    std::io::stdin().read_line(&mut line).unwrap();
    host.shutdown()?;
    for id in ["website", "fixture"] {
        let m = host.control().metrics(id)?;
        assert_eq!(
            (m.sockets, m.tasks, m.connections, m.io_bytes),
            (0, 0, 0, 0)
        );
    }
    println!("clean shutdown");
    Ok(())
}
