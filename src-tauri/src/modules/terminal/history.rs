//! Both PTY types use the same absolute byte offsets for replay and live data.
use base64::{engine::general_purpose::STANDARD, Engine};
use serde_json::{json, Value};
use std::collections::VecDeque;

pub(crate) const MAX_LOG: usize = 2 * 1024 * 1024;

#[derive(Default)]
pub struct History {
    bytes: VecDeque<u8>,
    start: u64,
}

impl History {
    pub fn append(&mut self, chunk: &[u8]) -> u64 {
        let offset = self.start + self.bytes.len() as u64;
        let extra = (self.bytes.len() + chunk.len()).saturating_sub(MAX_LOG);
        let remove = extra.min(self.bytes.len());
        self.bytes.drain(..remove);
        self.start += extra as u64;
        self.bytes.extend(&chunk[extra - remove..]);
        offset
    }

    pub fn tail(&self, limit: usize) -> (u64, Vec<u8>) {
        let skip = self.bytes.len().saturating_sub(limit);
        (
            self.start + skip as u64,
            self.bytes.range(skip..).copied().collect(),
        )
    }

    pub fn retained(&self) -> usize {
        self.bytes.len()
    }
    pub fn dropped(&self) -> u64 {
        self.start
    }
}

pub fn output_chunk(offset: u64, bytes: &[u8]) -> Value {
    json!({"offset": offset, "data": STANDARD.encode(bytes)})
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn snapshot_and_live_offsets_survive_rollover() {
        let mut log = History::default();
        assert_eq!(log.append(&vec![0; MAX_LOG + 5]), 0);
        assert_eq!(log.append(b"abc"), MAX_LOG as u64 + 5);
        assert_eq!(log.dropped(), 8);
        assert_eq!(log.tail(2), (MAX_LOG as u64 + 6, b"bc".to_vec()));
        assert_eq!(log.retained(), MAX_LOG);
        assert_eq!(log.tail(MAX_LOG).0, 8);
    }
}
