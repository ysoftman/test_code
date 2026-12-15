import { startTransition, useOptimistic, useRef, useState } from "react";

function UseOptimisticExample() {
  const [messages, setMessages] = useState([]);
  // 낙관적 업데이트: 서버 확인 전에 임시 목록에 바로 반영
  const [optimisticMessages, addOptimistic] = useOptimistic(messages, (current, newMessage) => [
    ...current,
    newMessage,
  ]);
  const inputRef = useRef(null);
  const idRef = useRef(0);

  const handleSubmit = (event) => {
    event.preventDefault();
    const form = event.target;
    const message = String(new FormData(form).get("message") ?? "").trim();
    if (!message) return;
    form.reset();
    inputRef.current?.focus();

    const id = idRef.current++;
    // addOptimistic 은 transition(Action) 안에서 호출해야 한다.
    // 밖에서 호출하면 React 가 낙관적 상태를 즉시 되돌려 "(전송 중...)" 이 보이지 않는다.
    // async transition 이 끝날 때까지 낙관적 항목이 유지된다.
    startTransition(async () => {
      addOptimistic({ id, text: message, pending: true });

      // 서버 저장 시뮬레이션
      await new Promise((resolve) => setTimeout(resolve, 1500));

      // await 이후의 setState 는 다시 startTransition 으로 감싸야
      // 낙관적 항목이 최종 항목으로 한 번에 교체된다 (감싸지 않으면 두 항목이 잠깐 함께 보인다)
      startTransition(() => {
        setMessages((prev) => [...prev, { id, text: message, pending: false }]);
      });
    });
  };

  return (
    <section className="card">
      <h2>useOptimistic</h2>
      <p>제출 즉시 낙관적으로 반영되고, 완료 시 최종 상태로 교체된다.</p>
      <form onSubmit={handleSubmit}>
        <input ref={inputRef} type="text" name="message" placeholder="message" />
        <button type="submit">send</button>
      </form>
      <ul>
        {optimisticMessages.map((msg) => (
          <li key={msg.id} className={msg.pending ? "pending" : ""}>
            {msg.text} {msg.pending ? "(전송 중...)" : "(전송 완료)"}
          </li>
        ))}
      </ul>
    </section>
  );
}

export default UseOptimisticExample;
