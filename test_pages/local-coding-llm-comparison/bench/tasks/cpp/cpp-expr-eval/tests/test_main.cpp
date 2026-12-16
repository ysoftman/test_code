// Test driver for cpp-expr-eval. Usage: test_bin <check-name>; exit 0 means
// pass. The answer is included first so that it has to bring its own headers.
#define main                                                                   \
  bench_answer_main // a stray main() in the answer must not clash with ours
#include "solution.cpp"
#undef main

#include <cmath>
#include <csignal>
#include <cstdio>
#include <cstdlib>
#include <optional>
#include <set>
#include <string>
#include <string_view>
#include <variant>
#include <vector>

namespace bench {

#define CHECK(cond)                                                            \
  do {                                                                         \
    if (!(cond)) {                                                             \
      std::fprintf(stderr, "check failed at line %d: %s\n", __LINE__, #cond);  \
      std::_Exit(1);                                                           \
    }                                                                          \
  } while (0)

std::optional<double> no_names(std::string_view) { return std::nullopt; }

std::optional<double> some_names(std::string_view name) {
  if (name == "x")
    return 3.0;
  if (name == "y_1")
    return 0.5;
  if (name == "rate2")
    return 10.0;
  if (name == "_tmp")
    return -4.0;
  if (name == "zero")
    return 0.0;
  if (name == "Big")
    return 1e6;
  return std::nullopt;
}

void value_is(int line, std::string_view expr, double want,
              const ::Lookup &lookup = no_names) {
  ::Result r = ::evaluate(expr, lookup);
  const double *got = std::get_if<double>(&r);
  if (got == nullptr) {
    const ::EvalError &e = std::get<::EvalError>(r);
    std::fprintf(stderr,
                 "line %d: \"%.*s\" gave error kind %d at %zu, want %g\n", line,
                 static_cast<int>(expr.size()), expr.data(),
                 static_cast<int>(e.kind), e.pos, want);
    std::_Exit(1);
  }
  if (!(std::fabs(*got - want) <= 1e-9 * std::fmax(1.0, std::fabs(want)))) {
    std::fprintf(stderr, "line %d: \"%.*s\" gave %.12g, want %.12g\n", line,
                 static_cast<int>(expr.size()), expr.data(), *got, want);
    std::_Exit(1);
  }
}

void error_is(int line, std::string_view expr, ::ErrorKind kind,
              std::size_t pos, const ::Lookup &lookup = no_names) {
  ::Result r = ::evaluate(expr, lookup);
  const ::EvalError *e = std::get_if<::EvalError>(&r);
  if (e == nullptr) {
    std::fprintf(stderr,
                 "line %d: \"%.*s\" gave %g, want error kind %d at %zu\n", line,
                 static_cast<int>(expr.size()), expr.data(),
                 std::get<double>(r), static_cast<int>(kind), pos);
    std::_Exit(1);
  }
  if (e->kind != kind || e->pos != pos) {
    std::fprintf(
        stderr,
        "line %d: \"%.*s\" gave error kind %d at %zu, want kind %d at %zu\n",
        line, static_cast<int>(expr.size()), expr.data(),
        static_cast<int>(e->kind), e->pos, static_cast<int>(kind), pos);
    std::_Exit(1);
  }
}

#define VALUE(...) value_is(__LINE__, __VA_ARGS__)
#define ERROR(...) error_is(__LINE__, __VA_ARGS__)

void arithmetic() {
  VALUE("42", 42);
  VALUE("  42  ", 42);
  VALUE("1 + 2 * 3", 7);
  VALUE("(1+2)*3", 9);
  VALUE("10/4", 2.5);
  VALUE("1.5+2.25", 3.75);
  VALUE("0.125 * 8", 1);
  VALUE("8/2/2", 2);
  VALUE("2-3-4", -5);
  VALUE("2*3+4*5", 26);
  VALUE("100 - 2 * (3 + 4) / 7", 98);
  VALUE("\t7 *\t( 2 + 1 )\t", 21);
  VALUE("0/5", 0);
  VALUE("1234567.5 + 0.25", 1234567.75);
}

void unary_minus() {
  VALUE("-3", -3);
  VALUE("--3", 3);
  VALUE("---3", -3);
  VALUE("2 - -3", 5);
  VALUE("2*-3", -6);
  VALUE("-(1+2)", -3);
  VALUE("- 4 / 2", -2);
  VALUE("-2 * -2", 4);
  VALUE("6 / -3", -2);
}

void power() {
  VALUE("2^10", 1024);
  VALUE("2 ^ 0.5 * 2 ^ 0.5", 2);
  VALUE("2*3^2", 18);
  VALUE("2^3*2", 16);
  VALUE("2^3^2", 512);
  VALUE("(2^3)^2", 64);
  VALUE("-2^2", -4);
  VALUE("(-2)^2", 4);
  VALUE("2^-2", 0.25);
  VALUE("-2^-2", -0.25);
  VALUE("2^-1^2", 0.5);
  VALUE("1 - 2^2", -3);
}

void variables() {
  VALUE("x", 3, some_names);
  VALUE("x*x + y_1", 9.5, some_names);
  VALUE("rate2 / (x + 2)", 2, some_names);
  VALUE("-_tmp ^ 2", -16, some_names);
  VALUE("Big+x", 1000003, some_names);
  VALUE("zero * 5 + x^x", 27, some_names);
  VALUE(" ( x ) ", 3, some_names);
  std::set<std::string> seen;
  ::Lookup recording = [&seen](std::string_view name) {
    seen.insert(std::string(name));
    return some_names(name);
  };
  VALUE("rate2*x - y_1+_tmp", 25.5, recording);
  CHECK((seen == std::set<std::string>{"rate2", "x", "y_1", "_tmp"}));
  double scale = 2;
  ::Lookup capturing =
      [&scale](std::string_view name) -> std::optional<double> {
    if (name == "scale")
      return scale;
    return std::nullopt;
  };
  VALUE("scale * 21", 42, capturing);
  scale = 0.5;
  VALUE("scale * 21", 10.5, capturing);
}

void unknown_name() {
  ERROR("foo", ::ErrorKind::UnknownName, 0);
  ERROR("2 * (3 + bar)", ::ErrorKind::UnknownName, 9);
  ERROR("x + nope", ::ErrorKind::UnknownName, 4, some_names);
  ERROR("  X", ::ErrorKind::UnknownName, 2, some_names);
  ERROR("x1 * 2", ::ErrorKind::UnknownName, 0, some_names);
  ERROR("rate2 - rate", ::ErrorKind::UnknownName, 8, some_names);
  ERROR("-y_", ::ErrorKind::UnknownName, 1, some_names);
}

void division_by_zero() {
  ERROR("1/0", ::ErrorKind::DivisionByZero, 1);
  ERROR("4 / (2 - 2)", ::ErrorKind::DivisionByZero, 2);
  ERROR("x / zero", ::ErrorKind::DivisionByZero, 2, some_names);
  ERROR("1 + 6 * 2 /(x - 3) - 1", ::ErrorKind::DivisionByZero, 10, some_names);
  ERROR("8/4/0.0", ::ErrorKind::DivisionByZero, 3);
  VALUE("0/5", 0);
  VALUE("5 / 0.5", 10);
}

void syntax_bad_token() {
  ERROR("2 $ 3", ::ErrorKind::Syntax, 2);
  ERROR("3 4", ::ErrorKind::Syntax, 2);
  ERROR("1+*2", ::ErrorKind::Syntax, 2);
  ERROR("(1+2))", ::ErrorKind::Syntax, 5);
  ERROR(")", ::ErrorKind::Syntax, 0);
  ERROR("2 * (3 + )", ::ErrorKind::Syntax, 9);
  ERROR("2 ( 3", ::ErrorKind::Syntax, 2);
  ERROR("(1 2)", ::ErrorKind::Syntax, 3);
  ERROR("1 + 2 = 3", ::ErrorKind::Syntax, 6);
  ERROR("x y_1", ::ErrorKind::Syntax, 2, some_names);
  ERROR("()", ::ErrorKind::Syntax, 1);
  ERROR("7 % 2", ::ErrorKind::Syntax, 2);
}

void syntax_unexpected_end() {
  ERROR("", ::ErrorKind::Syntax, 0);
  ERROR("   ", ::ErrorKind::Syntax, 3);
  ERROR("1+", ::ErrorKind::Syntax, 2);
  ERROR("1 + ", ::ErrorKind::Syntax, 4);
  ERROR("(1+2", ::ErrorKind::Syntax, 4);
  ERROR("2^", ::ErrorKind::Syntax, 2);
  ERROR("-", ::ErrorKind::Syntax, 1);
  ERROR("(", ::ErrorKind::Syntax, 1);
  ERROR("2*(3+4", ::ErrorKind::Syntax, 6);
  ERROR("x * (", ::ErrorKind::Syntax, 5, some_names);
}

// The view is neither null-terminated nor followed by readable memory.
void view_bounds() {
  std::string_view whole = "2+3456";
  VALUE(whole.substr(0, 3), 5);
  VALUE(std::string_view("12)*(").substr(0, 2), 12);
  VALUE(std::string_view("(1+2)*3").substr(1, 3), 3);
  VALUE(std::string_view("1.55").substr(0, 3), 1.5);
  VALUE(std::string_view("x1").substr(0, 1), 3, some_names);
  ERROR(std::string_view("1+2").substr(0, 2), ::ErrorKind::Syntax, 2);
  ERROR(std::string_view("(7)").substr(0, 2), ::ErrorKind::Syntax, 2);
  ERROR(std::string_view("rate2").substr(0, 4), ::ErrorKind::UnknownName, 0,
        some_names);
  // Heap blocks of the exact size: reading past the end trips AddressSanitizer.
  for (std::string_view text : {"1+2", "40 + x", "7", "2.5", "rate2", "3*"}) {
    std::vector<char> exact(text.begin(), text.end());
    std::string_view view(exact.data(), exact.size());
    if (text == "3*")
      ERROR(view, ::ErrorKind::Syntax, 2, some_names);
    else if (text == "1+2")
      VALUE(view, 3, some_names);
    else if (text == "40 + x")
      VALUE(view, 43, some_names);
    else if (text == "7")
      VALUE(view, 7, some_names);
    else if (text == "2.5")
      VALUE(view, 2.5, some_names);
    else
      VALUE(view, 10, some_names);
  }
}

void long_and_nested() {
  std::string sum;
  for (int i = 1; i <= 300; ++i) {
    if (i > 1)
      sum += " + ";
    sum += std::to_string(i);
  }
  VALUE(sum, 45150);
  std::string nested = std::string(200, '(') + "x" + std::string(200, ')');
  VALUE(nested, 3, some_names);
  std::string chain = "1";
  for (int i = 0; i < 100; ++i)
    chain = "(" + chain + " + 1) * 1";
  VALUE(chain, 101);
  std::string minus = std::string(101, '-') + "5";
  VALUE(minus, -5);
  ERROR(std::string(200, '(') + "1" + std::string(199, ')'),
        ::ErrorKind::Syntax, 400);
}

struct Entry {
  std::string_view name;
  void (*fn)();
};

const Entry kChecks[] = {
    {"arithmetic", arithmetic},
    {"unary_minus", unary_minus},
    {"power", power},
    {"variables", variables},
    {"unknown_name", unknown_name},
    {"division_by_zero", division_by_zero},
    {"syntax_bad_token", syntax_bad_token},
    {"syntax_unexpected_end", syntax_unexpected_end},
    {"view_bounds", view_bounds},
    {"long_and_nested", long_and_nested},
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
