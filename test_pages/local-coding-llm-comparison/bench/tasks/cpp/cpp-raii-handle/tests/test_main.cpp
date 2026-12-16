// Test driver for cpp-raii-handle. Usage: test_bin <check-name>; exit 0 means
// pass. The answer is included first so that it has to bring its own headers.
#define main                                                                   \
  bench_answer_main // a stray main() in the answer must not clash with ours
#include "solution.cpp"
#undef main

#include <csignal>
#include <cstdio>
#include <cstdlib>
#include <set>
#include <stdexcept>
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

// Fake handle API. Records every call and every misuse (closing or duplicating
// a handle that is not open, which includes -1 and double close).
struct Api {
  static inline std::set<int> open;
  static inline int next = 100;
  static inline int dups = 0;
  static inline int closes = 0;
  static inline int misuse = 0;
  static inline int fail_dups = 0;

  static int make() {
    int h = next++;
    open.insert(h);
    return h;
  }
  static int duplicate(int h) {
    ++dups;
    if (open.count(h) == 0)
      ++misuse;
    if (fail_dups > 0) {
      --fail_dups;
      throw std::runtime_error("duplicate failed");
    }
    return make();
  }
  static void close(int h) noexcept {
    ++closes;
    if (open.erase(h) == 0)
      ++misuse;
  }
};

using H = ::Handle<Api>;

void all_released() {
  CHECK(Api::open.empty());
  CHECK(Api::misuse == 0);
}

void lifetime() {
  {
    H a;
    CHECK(!a);
    CHECK(a.get() == -1);
    H b(-1);
    CHECK(!b);
    CHECK(b.get() == -1);
  }
  CHECK(Api::closes == 0);
  int raw = Api::make();
  {
    H h(raw);
    CHECK(static_cast<bool>(h));
    CHECK(h.get() == raw);
    CHECK(Api::open.size() == 1);
    CHECK(Api::closes == 0);
  }
  CHECK(Api::closes == 1);
  CHECK(Api::dups == 0);
  all_released();
}

void copy_ctor() {
  {
    int raw = Api::make();
    H a(raw);
    H b(a);
    CHECK(a.get() == raw);
    CHECK(b && b.get() != raw);
    CHECK(Api::open.count(b.get()) == 1);
    CHECK(Api::open.size() == 2);
    CHECK(Api::dups == 1);
    H e;
    H f(e);
    CHECK(!f && !e);
    CHECK(Api::dups == 1);
  }
  CHECK(Api::closes == 2);
  all_released();
}

void copy_assign() {
  {
    int ra = Api::make(), rb = Api::make();
    H a(ra), b(rb);
    H &ret = (b = a);
    CHECK(&ret == &b);
    CHECK(a.get() == ra);
    CHECK(Api::open.count(rb) == 0);
    CHECK(b && b.get() != ra && Api::open.count(b.get()) == 1);
    CHECK(Api::dups == 1 && Api::closes == 1);
    CHECK(Api::open.size() == 2);
    H e;
    b = e; // assigning an empty handle closes the target and calls no duplicate
    CHECK(!b);
    CHECK(Api::dups == 1 && Api::closes == 2);
    CHECK(Api::open.size() == 1);
    e = a; // assigning into an empty handle
    CHECK(e && e.get() != ra);
    CHECK(Api::dups == 2 && Api::closes == 2);
  }
  all_released();
}

void self_copy_assign() {
  {
    H a(Api::make());
    H &ref = a;
    a = ref;
    CHECK(static_cast<bool>(a));
    CHECK(Api::open.count(a.get()) == 1);
    CHECK(Api::open.size() == 1);
    CHECK(Api::misuse == 0);
    H e;
    H &eref = e;
    e = eref;
    CHECK(!e);
    CHECK(Api::open.size() == 1);
  }
  all_released();
}

void move_ctor() {
  int raw = Api::make();
  {
    H a(raw);
    H b(std::move(a));
    CHECK(b.get() == raw);
    CHECK(!a && a.get() == -1);
    CHECK(Api::dups == 0 && Api::closes == 0);
  }
  CHECK(Api::closes == 1);
  all_released();
}

void move_assign() {
  {
    int ra = Api::make(), rb = Api::make();
    H a(ra), b(rb);
    H &ret = (b = std::move(a));
    CHECK(&ret == &b);
    CHECK(b.get() == ra);
    CHECK(!a && a.get() == -1);
    CHECK(Api::open.count(rb) == 0 && Api::open.count(ra) == 1);
    CHECK(Api::dups == 0 && Api::closes == 1);
    int rc = Api::make();
    a = H(rc); // a moved-from handle can be assigned again
    CHECK(a.get() == rc);
    CHECK(Api::open.size() == 2);
    CHECK(Api::dups == 0 && Api::closes == 1);
  }
  CHECK(Api::closes == 3);
  all_released();
}

void self_move_assign() {
  int raw = Api::make();
  {
    H a(raw);
    H &ref = a;
    a = std::move(ref);
    CHECK(a.get() == raw);
    CHECK(Api::open.count(raw) == 1);
    CHECK(Api::closes == 0 && Api::dups == 0);
  }
  CHECK(Api::closes == 1);
  all_released();
}

void copy_assign_strong() {
  {
    int ra = Api::make(), rb = Api::make();
    H a(ra), b(rb);
    Api::fail_dups = 1;
    bool threw = false;
    try {
      b = a;
    } catch (const std::runtime_error &) {
      threw = true;
    }
    CHECK(threw);
    CHECK(b.get() == rb && a.get() == ra);
    CHECK(Api::open.count(rb) == 1 && Api::open.count(ra) == 1);
    CHECK(Api::open.size() == 2 && Api::closes == 0);

    Api::fail_dups = 1;
    threw = false;
    try {
      H c(a);
    } catch (const std::runtime_error &) {
      threw = true;
    }
    CHECK(threw);
    CHECK(Api::open.size() == 2 && Api::closes == 0);

    b = a; // works again once duplicate stops failing
    CHECK(b && b.get() != rb && b.get() != ra);
    CHECK(Api::open.size() == 2 && Api::closes == 1);
  }
  all_released();
}

void release_reset_swap() {
  {
    int r1 = Api::make(), r2 = Api::make(), r3 = Api::make();
    H a(r1);
    CHECK(a.release() == r1);
    CHECK(!a && a.get() == -1);
    CHECK(Api::closes == 0 && Api::open.count(r1) == 1);
    CHECK(a.release() == -1);
    a.reset(r1);
    CHECK(a.get() == r1 && Api::closes == 0);
    a.reset(r2);
    CHECK(a.get() == r2);
    CHECK(Api::closes == 1 && Api::open.count(r1) == 0);
    a.reset();
    CHECK(!a);
    CHECK(Api::closes == 2 && Api::open.count(r2) == 0);
    a.reset();
    CHECK(!a && Api::closes == 2);

    H x(r3), y;
    x.swap(y);
    CHECK(!x && y.get() == r3);
    int r4 = Api::make();
    x.reset(r4);
    x.swap(y);
    CHECK(x.get() == r3 && y.get() == r4);
    CHECK(Api::closes == 2 && Api::dups == 0);
  }
  CHECK(Api::closes == 4);
  all_released();
}

void vector_growth() {
  CHECK(std::is_nothrow_move_constructible_v<H>);
  CHECK(std::is_nothrow_move_assignable_v<H>);
  {
    std::vector<H> v;
    std::vector<int> raws;
    for (int i = 0; i < 50; ++i) {
      raws.push_back(Api::make());
      v.push_back(H(raws.back()));
    }
    CHECK(Api::dups == 0 && Api::closes == 0);
    for (int i = 0; i < 50; ++i)
      CHECK(v[static_cast<std::size_t>(i)].get() ==
            raws[static_cast<std::size_t>(i)]);
    v.erase(v.begin());
    CHECK(Api::dups == 0 && Api::closes == 1);
    CHECK(Api::open.count(raws[0]) == 0 && Api::open.size() == 49);
    CHECK(v.front().get() == raws[1] && v.back().get() == raws[49]);
  }
  CHECK(Api::closes == 50);
  all_released();
}

struct Entry {
  std::string_view name;
  void (*fn)();
};

const Entry kChecks[] = {
    {"lifetime", lifetime},
    {"copy_ctor", copy_ctor},
    {"copy_assign", copy_assign},
    {"self_copy_assign", self_copy_assign},
    {"move_ctor", move_ctor},
    {"move_assign", move_assign},
    {"self_move_assign", self_move_assign},
    {"copy_assign_strong", copy_assign_strong},
    {"release_reset_swap", release_reset_swap},
    {"vector_growth", vector_growth},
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
