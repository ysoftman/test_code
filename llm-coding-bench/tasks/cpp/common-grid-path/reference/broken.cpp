// Broken on purpose: breadth-first search picks the route with the fewest
// moves and reports its cost, so weights and the jump cost never steer the
// route.
#include <array>
#include <iostream>
#include <queue>
#include <string>
#include <vector>

int main() {
  int h = 0, w = 0;
  long long t = 0;
  std::cin >> h >> w >> t;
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

  std::vector<long long> cost(h * w, 0);
  std::vector<int> moves(h * w, -1);
  std::queue<int> queue;
  moves[start] = 0;
  queue.push(start);
  const auto visit = [&](int from, int to, long long step) {
    if (moves[to] < 0) {
      cost[to] = cost[from] + step;
      moves[to] = moves[from] + 1;
      queue.push(to);
    }
  };
  const int dr[4] = {-1, 1, 0, 0};
  const int dc[4] = {0, 0, -1, 1};
  while (!queue.empty()) {
    const int cur = queue.front();
    queue.pop();
    const int r = cur / w, c = cur % w;
    for (int d = 0; d < 4; ++d) {
      const int nr = r + dr[d], nc = c + dc[d];
      if (nr < 0 || nr >= h || nc < 0 || nc >= w || grid[nr][nc] == '#') {
        continue;
      }
      const char ch = grid[nr][nc];
      visit(cur, nr * w + nc, (ch >= '1' && ch <= '9') ? ch - '0' : 1);
    }
    if (partner[cur] >= 0) {
      visit(cur, partner[cur], t);
    }
  }
  if (moves[goal] < 0) {
    std::cout << -1 << '\n';
  } else {
    std::cout << cost[goal] << ' ' << moves[goal] << '\n';
  }
  return 0;
}
