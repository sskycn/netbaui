//! Optional host example. Copy into a NetbaServer application that uses build.rs.
//! Serve exact ASCII asset paths under the compiled base.
use bytes::Bytes;
use http::{HeaderValue, StatusCode};
use netbaserver::{
    Application, Error, HttpRequest, HttpResponse, Instance, InstanceContext, Job, Metadata,
    Module, Peer, Protocol, Result,
};
use std::sync::Arc;

mod site {
    include!(concat!(env!("OUT_DIR"), "/netbaui.rs"));
}

pub struct Website;

impl Module for Website {
    fn metadata(&self) -> Metadata {
        Metadata {
            name: "website",
            version: "1",
        }
    }

    fn protocols(&self) -> &[Protocol] {
        &[Protocol::Http, Protocol::Https]
    }

    fn validate(&self, instance: &Instance, config: &[u8]) -> Result<usize> {
        if !config.is_empty() || instance.endpoints.is_empty() {
            return Err(Error::Invalid(
                "website expects an endpoint and no module settings",
            ));
        }
        Ok(0)
    }

    fn create(&self, _: &InstanceContext) -> Result<Arc<dyn Application>> {
        Ok(Arc::new(Self))
    }
}

impl Application for Website {
    fn http(&self, _: InstanceContext, _: Peer, request: HttpRequest) -> Job<'_, HttpResponse> {
        Box::pin(async move {
            let mut response = HttpResponse::new(Bytes::new());
            let method = request.method().as_str();
            if !matches!(method, "GET" | "HEAD") {
                *response.status_mut() = StatusCode::METHOD_NOT_ALLOWED;
                response
                    .headers_mut()
                    .insert("allow", HeaderValue::from_static("GET, HEAD"));
                return Ok(response);
            }
            let asset = request
                .uri()
                .path()
                .strip_prefix(site::BASE)
                .and_then(|path| site::get(if path.is_empty() { "index.html" } else { path }));
            let Some(asset) = asset else {
                *response.status_mut() = StatusCode::NOT_FOUND;
                return Ok(response);
            };
            let accepted = request
                .headers()
                .get_all("accept-encoding")
                .iter()
                .filter_map(|value| value.to_str().ok());
            response
                .headers_mut()
                .insert("vary", HeaderValue::from_static("Accept-Encoding"));
            let Some(coding) =
                site::select_encoding(accepted, asset.brotli.is_some(), asset.gzip.is_some())
            else {
                *response.status_mut() = StatusCode::NOT_ACCEPTABLE;
                return Ok(response);
            };
            let headers = response.headers_mut();
            let bytes = match coding {
                "br" => asset.brotli,
                "gzip" => asset.gzip,
                _ => None,
            };
            if bytes.is_some() {
                headers.insert("content-encoding", HeaderValue::from_static(coding));
            }
            headers.insert("content-type", HeaderValue::from_static(asset.content_type));
            headers.insert("cache-control", HeaderValue::from_static("no-cache"));
            // NetbaRuntime computes Content-Length from the body and suppresses
            // HEAD payloads on the wire. Give both methods the same zero-copy view.
            *response.body_mut() = Bytes::from_static(bytes.unwrap_or(asset.bytes));
            Ok(response)
        })
    }
}
