// Test driver for cpp-ring-buffer. Usage: test_bin <check-name>; exit 0 means
// pass. The answer is included first so that it has to bring its own headers.
#define main                                                                   \
  bench_answer_main // a stray main() in the answer must not clash with ours
#include "solution.cpp"
#undef main

#include <algorithm>
#include <csignal>
#include <cstdio>
#include <cstdlib>
#include <deque>
#include <iterator>
#include <numeric>
#include <ranges>
#include <stdexcept>
#include <string>
#include <string_view>
#include <type_traits>
#include <utility>
#include <vector>

namespace bench {

#define CHECK(cond)                                                            \
  do {                                                                         \
    if (!(cond)) {                                                             \
      std::fprintf(stderr, "check failed at line %d: %s\n", __LINE__, #cond);  \
      std::_Exit(1);                                                           \
    }                                                                          \
  } while (0)

template <typename B> std::vector<int> contents(const B &b) {
  std::vector<int> out;
  for (std::size_t i = 0; i < b.size(); ++i)
    out.push_back(b[i]);
  return out;
}

// Capacity 5 holding 3,4,5,6,7: the storage has wrapped around and is full.
::RingBuffer<int, 5> wrapped() {
  ::RingBuffer<int, 5> b;
  for (int i = 1; i <= 7; ++i)
    b.push_back(i);
  return b;
}

template <typename F> bool throws_out_of_range(F &&f) {
  try {
    f();
  } catch (const std::out_of_range &) {
    return true;
  }
  return false;
}

void basic_fifo() {
  ::RingBuffer<int, 4> b;
  CHECK(b.empty() && !b.full());
  CHECK(b.size() == 0 && b.capacity() == 4);
  b.push_back(10);
  b.push_back(20);
  b.push_back(30);
  CHECK(!b.empty() && !b.full() && b.size() == 3);
  CHECK(b.front() == 10 && b.back() == 30);
  b.pop_front();
  CHECK(b.size() == 2 && b.front() == 20 && b.back() == 30);
  b.push_back(40);
  b.push_back(50);
  CHECK(b.full() && b.size() == 4);
  CHECK((contents(b) == std::vector<int>{20, 30, 40, 50}));
  b.front() = 21;
  b.back() = 51;
  b[1] = 31;
  CHECK((contents(b) == std::vector<int>{21, 31, 40, 51}));
  b.clear();
  CHECK(b.empty() && b.size() == 0 && b.capacity() == 4);
  b.push_back(7);
  CHECK(b.size() == 1 && b.front() == 7 && b.back() == 7);
}

void overwrite_when_full() {
  ::RingBuffer<int, 3> b;
  for (int i = 1; i <= 7; ++i)
    b.push_back(i);
  CHECK(b.full() && b.size() == 3);
  CHECK(b.front() == 5 && b.back() == 7);
  CHECK((contents(b) == std::vector<int>{5, 6, 7}));
  b.pop_front();
  CHECK(b.size() == 2 && b.front() == 6);
  b.push_back(8);
  b.push_back(9);
  CHECK((contents(b) == std::vector<int>{7, 8, 9}));
  ::RingBuffer<std::string, 1> one;
  one.push_back("a");
  one.push_back("b");
  CHECK(one.size() == 1 && one.front() == "b" && one.back() == "b");
}

void errors() {
  ::RingBuffer<int, 3> b;
  CHECK(throws_out_of_range([&] { b.front(); }));
  CHECK(throws_out_of_range([&] { b.back(); }));
  CHECK(throws_out_of_range([&] { b.pop_front(); }));
  CHECK(throws_out_of_range([&] { b.at(0); }));
  CHECK(b.empty());
  for (int i = 1; i <= 4; ++i)
    b.push_back(i); // 2,3,4
  CHECK(b.at(0) == 2 && b.at(2) == 4);
  CHECK(throws_out_of_range([&] { b.at(3); }));
  CHECK(throws_out_of_range([&] { b.at(100); }));
  b.at(1) = 30;
  const ::RingBuffer<int, 3> &cb = b;
  CHECK(cb.at(1) == 30 && cb[1] == 30 && cb.front() == 2 && cb.back() == 4);
  CHECK(throws_out_of_range([&] { cb.at(3); }));
  b.pop_front();
  CHECK(throws_out_of_range([&] { b.at(2); }));
  CHECK(b.size() == 2 && b.front() == 30);
}

// Random pushes and pops compared against std::deque.
void model_wraparound() {
  ::RingBuffer<int, 7> b;
  std::deque<int> model;
  unsigned state = 12345;
  for (int step = 0; step < 3000; ++step) {
    state = state * 1103515245u + 12345u;
    unsigned r = (state >> 16) % 10;
    if (r < 6) {
      if (model.size() == 7)
        model.pop_front();
      model.push_back(step);
      b.push_back(step);
    } else if (!model.empty()) {
      model.pop_front();
      b.pop_front();
    }
    CHECK(b.size() == model.size());
    CHECK(b.empty() == model.empty());
    CHECK(b.full() == (model.size() == 7));
    if (!model.empty())
      CHECK(b.front() == model.front() && b.back() == model.back());
    for (std::size_t i = 0; i < model.size(); ++i)
      CHECK(b[i] == model[i]);
    std::size_t n = 0;
    for (int x : b) {
      CHECK(n < model.size() && x == model[n]);
      ++n;
    }
    CHECK(n == model.size());
  }
}

void range_for() {
  ::RingBuffer<int, 5> e;
  int visits = 0;
  for (int x : e) {
    (void)x;
    ++visits;
  }
  CHECK(visits == 0);
  CHECK(e.begin() == e.end());

  auto b = wrapped();
  std::vector<int> seen;
  for (int x : b)
    seen.push_back(x);
  CHECK((seen == std::vector<int>{3, 4, 5, 6, 7}));
  CHECK(b.begin() != b.end());
  for (int &x : b)
    x *= 10;
  CHECK((contents(b) == std::vector<int>{30, 40, 50, 60, 70}));

  ::RingBuffer<int, 5> part;
  part.push_back(1);
  part.push_back(2);
  seen.clear();
  for (auto it = part.begin(); it != part.end(); ++it)
    seen.push_back(*it);
  CHECK((seen == std::vector<int>{1, 2}));
}

// A template on purpose. Outside a template the discarded branch of an
// `if constexpr` is still compiled, so a missing iterator -> const_iterator
// conversion would fail the whole build. Here the condition depends on B, the
// branch is dropped, and the missing conversion costs const_iteration alone
// (its CHECK on std::is_convertible_v has failed by then).
template <typename B> void const_iterator_from_iterator(B &b) {
  using It = typename B::iterator;
  using CIt = typename B::const_iterator;
  if constexpr (std::is_convertible_v<It, CIt>) {
    CIt ci = b.begin();
    CHECK(*ci == 3);
    ++ci;
    CHECK(*ci == 4);
  }
}

void const_iteration() {
  using B = ::RingBuffer<int, 5>;
  B b = wrapped();
  const B &cb = b;
  CHECK((std::is_same_v<decltype(*b.begin()), int &>));
  CHECK((std::is_same_v<decltype(*cb.begin()), const int &>));
  CHECK((std::is_same_v<decltype(*b.cbegin()), const int &>));
  CHECK((std::is_same_v<decltype(cb.begin()), B::const_iterator>));
  CHECK((std::is_same_v<decltype(b.cend()), B::const_iterator>));
  CHECK((std::is_convertible_v<B::iterator, B::const_iterator>));
  CHECK((!std::is_convertible_v<B::const_iterator, B::iterator>));
  std::vector<int> seen;
  for (const int &x : cb)
    seen.push_back(x);
  CHECK((seen == std::vector<int>{3, 4, 5, 6, 7}));
  seen.clear();
  for (auto it = b.cbegin(); it != b.cend(); ++it)
    seen.push_back(*it);
  CHECK((seen == std::vector<int>{3, 4, 5, 6, 7}));
  const_iterator_from_iterator(b);
}

template <typename B> void iterator_concept_impl() {
  using It = typename B::iterator;
  using CIt = typename B::const_iterator;
  CHECK(std::bidirectional_iterator<It>);
  CHECK(std::bidirectional_iterator<CIt>);
  CHECK(std::ranges::bidirectional_range<B>);
  CHECK(std::ranges::bidirectional_range<const B>);
  if constexpr (std::bidirectional_iterator<It> &&
                std::bidirectional_iterator<CIt>) {
    B b = wrapped();
    It it = b.end();
    --it;
    CHECK(*it == 7);
    It old = it--;
    CHECK(*old == 7 && *it == 6);
    old = it++;
    CHECK(*old == 6 && *it == 7);
    It &ref = ++it;
    CHECK(&ref == &it && it == b.end());
    CHECK(*std::prev(b.end(), 2) == 6);
    CHECK(*std::next(b.begin(), 4) == 7);
    CHECK(std::next(b.begin(), 5) == b.end());
    It a = b.begin(), c = b.begin();
    CHECK(a == c);
    ++c;
    CHECK(a != c);
    const B &cb = b;
    CIt cit = cb.end();
    --cit;
    CHECK(*cit == 7);

    ::RingBuffer<std::pair<int, std::string>, 2> pairs;
    using P = std::pair<int, std::string>;
    pairs.push_back(P(1, "one"));
    pairs.push_back(P(2, "two"));
    pairs.push_back(P(3, "three"));
    CHECK(pairs.begin()->first == 2 && pairs.begin()->second == "two");
    pairs.begin()->first = 20;
    CHECK(pairs.cbegin()->first == 20);
  }
}
void iterator_concept() { iterator_concept_impl<::RingBuffer<int, 5>>(); }

template <typename B> void algorithms_impl() {
  using It = typename B::iterator;
  using CIt = typename B::const_iterator;
  CHECK(std::forward_iterator<It>);
  CHECK(std::forward_iterator<CIt>);
  if constexpr (std::forward_iterator<It> && std::forward_iterator<CIt>) {
    B b = wrapped();
    const B &cb = b;
    CHECK(std::distance(b.begin(), b.end()) == 5);
    CHECK(std::distance(cb.begin(), cb.end()) == 5);
    auto found = std::find(b.begin(), b.end(), 6);
    CHECK(found != b.end() && *found == 6);
    CHECK(std::distance(b.begin(), found) == 3);
    CHECK(std::find(b.begin(), b.end(), 1) == b.end());
    CHECK(std::count_if(cb.begin(), cb.end(), [](int x) { return x % 2; }) ==
          3);
    CHECK(std::accumulate(cb.begin(), cb.end(), 0) == 25);
    CHECK(*std::max_element(b.begin(), b.end()) == 7);
    CHECK(*std::min_element(cb.cbegin(), cb.cend()) == 3);
    CHECK(std::is_sorted(b.begin(), b.end()));
    std::vector<int> out;
    std::copy(cb.begin(), cb.end(), std::back_inserter(out));
    CHECK((out == std::vector<int>{3, 4, 5, 6, 7}));
    std::vector<int> built(b.begin(), b.end());
    CHECK(built == out);
    CHECK(std::equal(b.begin(), b.end(), out.begin(), out.end()));
    std::replace(b.begin(), b.end(), 5, 50);
    std::transform(b.begin(), b.end(), b.begin(), [](int x) { return x + 1; });
    CHECK((contents(b) == std::vector<int>{4, 5, 51, 7, 8}));
    std::fill(b.begin(), b.end(), 9);
    CHECK((contents(b) == std::vector<int>{9, 9, 9, 9, 9}));
    B empty;
    CHECK(std::distance(empty.begin(), empty.end()) == 0);
    CHECK(std::find(empty.begin(), empty.end(), 1) == empty.end());
  }
}
void algorithms() { algorithms_impl<::RingBuffer<int, 5>>(); }

template <typename B> void reverse_and_ranges_impl() {
  using It = typename B::iterator;
  CHECK(std::bidirectional_iterator<It>);
  CHECK(std::ranges::bidirectional_range<B>);
  if constexpr (std::bidirectional_iterator<It> &&
                std::ranges::bidirectional_range<B>) {
    B b = wrapped();
    std::vector<int> backwards(std::make_reverse_iterator(b.end()),
                               std::make_reverse_iterator(b.begin()));
    CHECK((backwards == std::vector<int>{7, 6, 5, 4, 3}));
    std::reverse(b.begin(), b.end());
    CHECK((contents(b) == std::vector<int>{7, 6, 5, 4, 3}));
    CHECK(b.front() == 7 && b.back() == 3);
    auto found = std::ranges::find(b, 5);
    CHECK(found != b.end() && *found == 5);
    CHECK(std::ranges::find(b, 99) == b.end());
    CHECK(std::ranges::count_if(b, [](int x) { return x > 4; }) == 3);
    CHECK(std::ranges::distance(b) == 5);
    std::vector<int> viewed;
    for (int x : b | std::views::reverse)
      viewed.push_back(x);
    CHECK((viewed == std::vector<int>{3, 4, 5, 6, 7}));
    b.pop_front();
    b.pop_front();
    std::reverse(b.begin(), b.end());
    CHECK((contents(b) == std::vector<int>{3, 4, 5}));
  }
}
void reverse_and_ranges() { reverse_and_ranges_impl<::RingBuffer<int, 5>>(); }

struct Counted {
  static inline int copies = 0;
  int v = 0;
  Counted() = default;
  explicit Counted(int x) : v(x) {}
  Counted(const Counted &o) : v(o.v) { ++copies; }
  Counted &operator=(const Counted &o) {
    v = o.v;
    ++copies;
    return *this;
  }
  Counted(Counted &&o) noexcept : v(std::exchange(o.v, -1)) {}
  Counted &operator=(Counted &&o) noexcept {
    v = std::exchange(o.v, -1);
    return *this;
  }
};

void move_push() {
  ::RingBuffer<Counted, 3> b;
  Counted::copies = 0;
  for (int i = 1; i <= 5; ++i)
    b.push_back(Counted(i));
  Counted named(6);
  b.push_back(std::move(named));
  CHECK(Counted::copies == 0);
  CHECK(b[0].v == 4 && b[1].v == 5 && b[2].v == 6);
  Counted kept(7);
  b.push_back(kept);
  CHECK(Counted::copies >= 1);
  CHECK(kept.v == 7 && b.back().v == 7 && b.front().v == 5);

  ::RingBuffer<std::string, 2> s;
  std::string big(200, 'x');
  s.push_back(std::move(big));
  s.push_back(std::string(300, 'y'));
  s.push_back(std::string(400, 'z'));
  CHECK(s.front() == std::string(300, 'y') &&
        s.back() == std::string(400, 'z'));
}

struct Entry {
  std::string_view name;
  void (*fn)();
};

const Entry kChecks[] = {
    {"basic_fifo", basic_fifo},
    {"overwrite_when_full", overwrite_when_full},
    {"errors", errors},
    {"model_wraparound", model_wraparound},
    {"range_for", range_for},
    {"const_iteration", const_iteration},
    {"iterator_concept", iterator_concept},
    {"algorithms", algorithms},
    {"reverse_and_ranges", reverse_and_ranges},
    {"move_push", move_push},
};

int run(int argc, char **argv) {
  // Turn abort()/terminate() into a plain exit so no crash report is written.
  std::signal(SIGABRT, [](int) { std::_Exit(70); });
  std::set_terminate([] {
    std::fprintf(stderr, "std::terminate called\n");
    std::_Exit(70);
  });
  if (argc != 2)
    return 2;
  for (const Entry &e : kChecks) {
    if (e.name != argv[1])
      continue;
    try {
      e.fn();
    } catch (const std::exception &ex) {
      std::fprintf(stderr, "unexpected exception: %s\n", ex.what());
      return 1;
    } catch (...) {
      std::fprintf(stderr, "unexpected exception\n");
      return 1;
    }
    return 0;
  }
  std::fprintf(stderr, "unknown check: %s\n", argv[1]);
  return 2;
}

} // namespace bench

int main(int argc, char **argv) { return bench::run(argc, argv); }
