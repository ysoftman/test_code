// Compiles, but unary minus binds tighter than ^, ^ associates to the left and
// a division by zero reports the position after the divisor.
#include <cctype>
#include <cmath>
#include <cstddef>
#include <functional>
#include <optional>
#include <string>
#include <string_view>
#include <variant>

enum class ErrorKind { Syntax, UnknownName, DivisionByZero };

struct EvalError {
  ErrorKind kind;
  std::size_t pos;
};

using Result = std::variant<double, EvalError>;
using Lookup = std::function<std::optional<double>(std::string_view)>;

namespace {

// Recursive descent parser that evaluates while it parses. Errors travel as an
// EvalError exception up to evaluate().
class Parser {
public:
  Parser(std::string_view src, const Lookup &lookup)
      : src_(src), lookup_(lookup) {}

  double parse_all() {
    double value = expr();
    if (peek() != kEnd)
      fail(ErrorKind::Syntax);
    return value;
  }

private:
  static constexpr int kEnd = -1;

  [[noreturn]] void fail(ErrorKind kind) { throw EvalError{kind, pos_}; }

  // Next character after skipping blanks, or kEnd.
  int peek() {
    while (pos_ < src_.size() && (src_[pos_] == ' ' || src_[pos_] == '\t'))
      ++pos_;
    return pos_ < src_.size() ? static_cast<unsigned char>(src_[pos_]) : kEnd;
  }
  bool accept(char c) {
    if (peek() != c)
      return false;
    ++pos_;
    return true;
  }
  bool at(int (*pred)(int)) const {
    return pos_ < src_.size() && pred(static_cast<unsigned char>(src_[pos_]));
  }

  double expr() {
    double value = term();
    for (;;) {
      if (accept('+'))
        value += term();
      else if (accept('-'))
        value -= term();
      else
        return value;
    }
  }
  double term() {
    double value = power();
    for (;;) {
      if (accept('*')) {
        value *= power();
      } else if (peek() == '/') {
        ++pos_;
        double divisor = power();
        if (divisor == 0)
          fail(ErrorKind::DivisionByZero);
        value /= divisor;
      } else {
        return value;
      }
    }
  }
  double power() {
    double value = unary();
    while (accept('^'))
      value = std::pow(value, unary());
    return value;
  }
  double unary() { return accept('-') ? -unary() : atom(); }
  double atom() {
    int c = peek();
    std::size_t start = pos_;
    if (c == '(') {
      ++pos_;
      double value = expr();
      if (!accept(')'))
        fail(ErrorKind::Syntax);
      return value;
    }
    if (c != kEnd && std::isdigit(c)) {
      while (at(std::isdigit))
        ++pos_;
      if (pos_ + 1 < src_.size() && src_[pos_] == '.' &&
          std::isdigit(static_cast<unsigned char>(src_[pos_ + 1]))) {
        ++pos_;
        while (at(std::isdigit))
          ++pos_;
      }
      return std::stod(std::string(src_.substr(start, pos_ - start)));
    }
    if (c != kEnd && (std::isalpha(c) || c == '_')) {
      while (at(std::isalnum) || (pos_ < src_.size() && src_[pos_] == '_'))
        ++pos_;
      if (std::optional<double> value =
              lookup_(src_.substr(start, pos_ - start)))
        return *value;
      throw EvalError{ErrorKind::UnknownName, start};
    }
    fail(ErrorKind::Syntax);
  }

  std::string_view src_;
  const Lookup &lookup_;
  std::size_t pos_ = 0;
};

} // namespace

Result evaluate(std::string_view expr, const Lookup &lookup) {
  try {
    return Parser(expr, lookup).parse_all();
  } catch (const EvalError &error) {
    return error;
  }
}
