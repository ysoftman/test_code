//! Cheapest path on a weighted grid with teleport pads (reference solution).

use std::cmp::Reverse;
use std::collections::BinaryHeap;
use std::io::{self, Read};

fn solve(input: &str) -> String {
    let mut lines = input.lines();
    let header: Vec<usize> = lines
        .next()
        .unwrap_or("")
        .split_whitespace()
        .map(|x| x.parse().expect("header must be three integers"))
        .collect();
    let (h, w, t) = (header[0], header[1], header[2] as u64);
    let grid: Vec<&[u8]> = lines.take(h).map(|l| l.trim_end().as_bytes()).collect();

    let mut start = 0;
    let mut goal = 0;
    let mut partner: Vec<Option<usize>> = vec![None; h * w];
    let mut first_pad: [Option<usize>; 26] = [None; 26];
    for (r, row) in grid.iter().enumerate() {
        for (c, &cell) in row.iter().enumerate() {
            let id = r * w + c;
            match cell {
                b'S' => start = id,
                b'E' => goal = id,
                ch @ b'a'..=b'z' => {
                    let slot = &mut first_pad[(ch - b'a') as usize];
                    if let Some(other) = *slot {
                        partner[id] = Some(other);
                        partner[other] = Some(id);
                    } else {
                        *slot = Some(id);
                    }
                }
                _ => {}
            }
        }
    }

    // (cost, moves) compared lexicographically
    let mut best = vec![(u64::MAX, 0u32); h * w];
    best[start] = (0, 0);
    let mut heap = BinaryHeap::new();
    heap.push(Reverse((0u64, 0u32, start)));
    while let Some(Reverse((cost, moves, cur))) = heap.pop() {
        if (cost, moves) != best[cur] {
            continue;
        }
        if cur == goal {
            return format!("{cost} {moves}");
        }
        let (r, c) = (cur / w, cur % w);
        let mut edges: Vec<(usize, u64)> = Vec::with_capacity(5);
        let mut walk = |nr: usize, nc: usize| {
            let ch = grid[nr][nc];
            if ch != b'#' {
                let step = if ch.is_ascii_digit() {
                    (ch - b'0') as u64
                } else {
                    1
                };
                edges.push((nr * w + nc, step));
            }
        };
        if r > 0 {
            walk(r - 1, c);
        }
        if r + 1 < h {
            walk(r + 1, c);
        }
        if c > 0 {
            walk(r, c - 1);
        }
        if c + 1 < w {
            walk(r, c + 1);
        }
        if let Some(other) = partner[cur] {
            edges.push((other, t));
        }
        for (next, step) in edges {
            let cand = (cost + step, moves + 1);
            if cand < best[next] {
                best[next] = cand;
                heap.push(Reverse((cand.0, cand.1, next)));
            }
        }
    }
    "-1".to_string()
}

fn main() {
    let mut input = String::new();
    io::stdin().read_to_string(&mut input).expect("read stdin");
    println!("{}", solve(&input));
}
