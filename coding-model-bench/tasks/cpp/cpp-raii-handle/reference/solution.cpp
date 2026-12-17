#include <utility>

template <typename Api> class Handle {
public:
  Handle() noexcept = default;
  explicit Handle(int raw) noexcept : raw_(raw) {}
  ~Handle() { close_current(); }

  Handle(const Handle &other)
      : raw_(other.raw_ == -1 ? -1 : Api::duplicate(other.raw_)) {}

  Handle &operator=(const Handle &other) {
    if (this != &other) {
      Handle copy(other); // may throw; *this is untouched until it succeeds
      swap(copy);
    }
    return *this;
  }

  Handle(Handle &&other) noexcept : raw_(std::exchange(other.raw_, -1)) {}

  Handle &operator=(Handle &&other) noexcept {
    if (this != &other) {
      close_current();
      raw_ = std::exchange(other.raw_, -1);
    }
    return *this;
  }

  int get() const noexcept { return raw_; }
  explicit operator bool() const noexcept { return raw_ != -1; }

  int release() noexcept { return std::exchange(raw_, -1); }

  void reset(int raw = -1) noexcept {
    close_current();
    raw_ = raw;
  }

  void swap(Handle &other) noexcept { std::swap(raw_, other.raw_); }

private:
  void close_current() noexcept {
    if (raw_ != -1)
      Api::close(raw_);
  }

  int raw_ = -1;
};
