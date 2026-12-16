// Cheapest path on a weighted grid with teleport pads (reference solution).
#include <array>
#include <functional>
#include <iostream>
#include <limits>
#include <queue>
#include <string>
#include <tuple>
#include <utility>
#include <vector>

int main() {
  std::ios::sync_with_stdio(false);
  std::cin.tie(nullptr);

  int h = 0, w = 0;
  long long t = 0;
  if (!(std::cin >> h >> w >> t)) {
    return 1;
  }
  std::vector<std::string> grid(h);
  for (auto &row : grid) {
    std::cin >> row;
  }

  int start = -1, goal = -1;
  std::vector<int> partner(h * w, -1);
  std::array<int, 26> first_pad;
  first_pad.fill(-1);
  for (int r = 0; r < h; ++r) {
    for (int c = 0; c < w; ++c) {
      const char ch = grid[r][c];
      const int id = r * w + c;
      if (ch == 'S') {
        start = id;
      } else if (ch == 'E') {
        goal = id;
      } else if (ch >= 'a' && ch <= 'z') {
        int &other = first_pad[ch - 'a'];
        if (other >= 0) {
          partner[id] = other;
          partner[other] = id;
        } else {
          other = id;
        }
      }
    }
  }

  // (cost, moves) compared lexicographically
  using Best = std::pair<long long, int>;
  using State = std::tuple<long long, int, int>;
  std::vector<Best> best(h * w, {std::numeric_limits<long long>::max(), 0});
  std::priority_queue<State, std::vector<State>, std::greater<>> heap;
  best[start] = {0, 0};
  heap.emplace(0, 0, start);
  const auto relax = [&](int cell, long long cost, int moves) {
    const Best cand{cost, moves};
    if (cand < best[cell]) {
      best[cell] = cand;
      heap.emplace(cost, moves, cell);
    }
  };
  const int dr[4] = {-1, 1, 0, 0};
  const int dc[4] = {0, 0, -1, 1};
  while (!heap.empty()) {
    const auto [cost, moves, cur] = heap.top();
    heap.pop();
    if (Best{cost, moves} != best[cur]) {
      continue;
    }
    if (cur == goal) {
      std::cout << cost << ' ' << moves << '\n';
      return 0;
    }
    const int r = cur / w, c = cur % w;
    for (int d = 0; d < 4; ++d) {
      const int nr = r + dr[d], nc = c + dc[d];
      if (nr < 0 || nr >= h || nc < 0 || nc >= w || grid[nr][nc] == '#') {
        continue;
      }
      const char ch = grid[nr][nc];
      const int step = (ch >= '1' && ch <= '9') ? ch - '0' : 1;
      relax(nr * w + nc, cost + step, moves + 1);
    }
    if (partner[cur] >= 0) {
      relax(partner[cur], cost + t, moves + 1);
    }
  }
  std::cout << -1 << '\n';
  return 0;
}
