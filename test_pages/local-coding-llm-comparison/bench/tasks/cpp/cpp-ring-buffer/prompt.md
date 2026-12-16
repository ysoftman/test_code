# Fixed-capacity ring buffer with iterators

Write `solution.cpp` in C++20 using only the standard library. Do not define `main`.

Implement `template <typename T, std::size_t N> class RingBuffer`, a queue that holds at most `N` elements (`N > 0`). When it is full, pushing a new element overwrites the oldest one. `T` is default-constructible, copyable and movable, so keeping the elements in a `std::array<T, N>` is fine. The class is default-constructible and copyable.

Elements are always numbered from the oldest (index 0) to the newest (index `size() - 1`), no matter where they sit in the storage.

Public members:

- `using value_type = T;` and the nested types `iterator` and `const_iterator`
- `std::size_t size() const`, `std::size_t capacity() const` (returns `N`), `bool empty() const`, `bool full() const`
- `void push_back(const T& value)` and `void push_back(T&& value)`. The second overload must move from its argument, never copy.
- `void pop_front()` removes the oldest element.
- `T& front()` and `T& back()` return the oldest and the newest element.
- `T& operator[](std::size_t i)` returns the element at index `i` without checking.
- `T& at(std::size_t i)` does the same with a bounds check.
- `void clear()` makes the buffer empty.
- `front`, `back`, `operator[]` and `at` also have `const` overloads returning `const T&`.
- `begin()` and `end()` return `iterator` on a non-const buffer and `const_iterator` on a const one. `cbegin()` and `cend()` always return `const_iterator`.

`front`, `back` and `pop_front` on an empty buffer, and `at(i)` with `i >= size()`, throw `std::out_of_range` and leave the buffer unchanged.

Iterators:

- Iteration goes from the oldest element to the newest and visits exactly `size()` elements, also when the buffer is full or has wrapped around.
- Both iterator types must satisfy `std::bidirectional_iterator`: default construction, `*`, `->`, pre- and post-increment, pre- and post-decrement, `==`, and the usual member types such as `value_type` and `difference_type`. `--end()` refers to the newest element.
- `*it` is `T&` for `iterator` and `const T&` for `const_iterator`.
- `iterator` converts implicitly to `const_iterator`, but not the other way round.
- The buffer must work with range-based `for`, with `<algorithm>` and `<numeric>` functions such as `std::find`, `std::count_if`, `std::accumulate`, `std::copy` and `std::reverse`, with `std::reverse_iterator`, and with `std::ranges` algorithms and views.
