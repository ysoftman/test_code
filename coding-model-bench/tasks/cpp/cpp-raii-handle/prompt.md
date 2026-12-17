# RAII handle with copy and move

Write `solution.cpp` in C++20 using only the standard library. Do not define `main`.

Implement a class template `Handle<Api>` that owns one integer resource handle, in the spirit of a file descriptor wrapper. The value `-1` means "no handle"; a `Handle` holding `-1` is *empty*.

`Api` is supplied by the caller and has two static functions:

- `static int duplicate(int h);` returns a new, distinct handle to the same resource. It may throw.
- `static void close(int h) noexcept;` releases one handle.

Every handle a `Handle` owns must be passed to `Api::close` exactly once, and neither `Api` function may ever be called with `-1` or with a handle that was already closed.

Public members:

- `Handle() noexcept` creates an empty object.
- `explicit Handle(int raw) noexcept` takes ownership of `raw` (which may be `-1`).
- `~Handle()` closes the owned handle, if any.
- Copy constructor: the new object owns `Api::duplicate` of the source's handle. Copying an empty object gives an empty object and calls nothing.
- Copy assignment: the target ends up owning a fresh duplicate and its previous handle is closed. It gives the strong exception guarantee: if `duplicate` throws, the exception propagates and the target still owns its previous handle, still open. Self-assignment is safe: afterwards the object still owns exactly one open handle and nothing is leaked or closed twice.
- Move constructor and move assignment are `noexcept`, never call `duplicate`, and leave the source empty. Move assignment closes the target's previous handle. Self-move-assignment leaves the object unchanged. A moved-from object can be assigned to again.
- `int get() const noexcept` returns the owned handle or `-1`.
- `explicit operator bool() const noexcept` is true when the object is not empty.
- `int release() noexcept` gives up ownership without closing, returns the handle (or `-1`) and leaves the object empty.
- `void reset(int raw = -1) noexcept` closes the owned handle, if any, then takes ownership of `raw`.
- `void swap(Handle& other) noexcept` exchanges the two handles without calling `Api`.

Both assignment operators return `*this`. A `std::vector<Handle<Api>>` must be able to grow and erase elements without ever calling `duplicate`.
