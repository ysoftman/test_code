// Compiles, but iterators store the physical slot index: begin() equals end()
// when the buffer is full, so a full buffer iterates as if it were empty.
#include <array>
#include <cstddef>
#include <iterator>
#include <stdexcept>
#include <type_traits>
#include <utility>

template <typename T, std::size_t N> class RingBuffer {
  template <bool Const> class Iter {
    using Owner = std::conditional_t<Const, const RingBuffer, RingBuffer>;

  public:
    using iterator_category = std::bidirectional_iterator_tag;
    using value_type = T;
    using difference_type = std::ptrdiff_t;
    using reference = std::conditional_t<Const, const T &, T &>;
    using pointer = std::conditional_t<Const, const T *, T *>;

    Iter() = default;
    Iter(Owner *owner, std::size_t index) : owner_(owner), index_(index) {}
    template <bool C>
      requires(Const && !C)
    Iter(const Iter<C> &other) : owner_(other.owner_), index_(other.index_) {}

    reference operator*() const { return owner_->data_[index_]; }
    pointer operator->() const { return &owner_->data_[index_]; }
    Iter &operator++() {
      index_ = (index_ + 1) % N;
      return *this;
    }
    Iter operator++(int) {
      Iter old = *this;
      index_ = (index_ + 1) % N;
      return old;
    }
    Iter &operator--() {
      index_ = (index_ + N - 1) % N;
      return *this;
    }
    Iter operator--(int) {
      Iter old = *this;
      index_ = (index_ + N - 1) % N;
      return old;
    }
    friend bool operator==(const Iter &, const Iter &) = default;

  private:
    template <bool> friend class Iter;
    Owner *owner_ = nullptr;
    std::size_t index_ = 0; // physical slot in the storage
  };

public:
  using value_type = T;
  using iterator = Iter<false>;
  using const_iterator = Iter<true>;

  std::size_t size() const { return size_; }
  std::size_t capacity() const { return N; }
  bool empty() const { return size_ == 0; }
  bool full() const { return size_ == N; }

  void push_back(const T &value) { slot_for_push() = value; }
  void push_back(T &&value) { slot_for_push() = std::move(value); }

  void pop_front() {
    require(size_ > 0);
    head_ = (head_ + 1) % N;
    --size_;
  }
  void clear() { head_ = size_ = 0; }

  T &operator[](std::size_t i) { return data_[(head_ + i) % N]; }
  const T &operator[](std::size_t i) const { return data_[(head_ + i) % N]; }
  T &at(std::size_t i) { return require(i < size_), (*this)[i]; }
  const T &at(std::size_t i) const { return require(i < size_), (*this)[i]; }
  T &front() { return at(0); }
  const T &front() const { return at(0); }
  T &back() { return require(size_ > 0), (*this)[size_ - 1]; }
  const T &back() const { return require(size_ > 0), (*this)[size_ - 1]; }

  iterator begin() { return {this, head_}; }
  iterator end() { return {this, (head_ + size_) % N}; }
  const_iterator begin() const { return {this, head_}; }
  const_iterator end() const { return {this, (head_ + size_) % N}; }
  const_iterator cbegin() const { return begin(); }
  const_iterator cend() const { return end(); }

private:
  static void require(bool ok) {
    if (!ok)
      throw std::out_of_range("RingBuffer: index out of range");
  }
  T &slot_for_push() {
    if (size_ == N)
      head_ = (head_ + 1) % N; // drop the oldest element
    else
      ++size_;
    return (*this)[size_ - 1];
  }

  std::array<T, N> data_{};
  std::size_t head_ = 0;
  std::size_t size_ = 0;
};
