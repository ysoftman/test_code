/*
 * Kubernetes 편의 시나리오 데이터.
 *
 * Pod 이름 해시, IP, 점수는 실제 형식을 따른 예시 값이다.
 * - pod-template-hash 와 Pod 이름 끝 5글자는 Kubernetes 가 쓰는 글자(모음과 0·1·3 이 없는
 *   "bcdfghjklmnpqrstvwxz2456789")로만 만들었다.
 * - Pod IP 는 node 마다 10.244.N.0/24 대역을 받는 흔한 구성(kubeadm + flannel 기본값)을 따랐다.
 * - ClusterIP 는 kubeadm 기본 Service 대역 10.96.0.0/12 안의 값이다.
 * - 이벤트 문구는 Kubernetes 소스(master)의 형식 문자열을 그대로 따른다. 이벤트는 Pod 하나에 하나씩 생기므로
 *   같은 이벤트가 여러 Pod 에 생긴 것은 제목에 ×N 을 붙여 한 줄로 묶고, 내용에는 실제 형식대로 한 건만 적는다.
 */

export const RS_NAME = "web-7d9c6b8f5";

export const NODES = ["node-1", "node-2", "node-3"];

// node: 처음 배정되는 node index. d 는 node-2 가 죽은 뒤 ReplicaSet 이 새로 만드는 Pod 다
export const PODS = [
	{ key: "a", suffix: "x2k4p", node: 0, ip: "10.244.1.4" },
	{ key: "b", suffix: "m7bqz", node: 1, ip: "10.244.2.7" },
	{ key: "c", suffix: "t9w5c", node: 2, ip: "10.244.3.5" },
	{ key: "d", suffix: "h6ndr", node: 2, ip: "10.244.3.8" },
];
export const podName = (pod) => `${RS_NAME}-${pod.suffix}`;

// 사용자가 적는 원하는 상태. label 은 flow 형식으로 줄 수를 줄여 코드 창 한 화면에 들어오게 했다
export const WEB_YAML = [
	"apiVersion: apps/v1",
	"kind: Deployment",
	"metadata:",
	"  name: web",
	"spec:",
	"  replicas: 3",
	"  selector:",
	"    matchLabels: { app: web }",
	"  template:",
	"    metadata:",
	"      labels: { app: web }",
	"    spec:",
	"      containers:",
	"        - name: nginx",
	"          image: nginx",
];
export const WEB_LINE = { replicas: 5, image: 14 };

export const SVC_YAML = [
	"apiVersion: v1",
	"kind: Service",
	"metadata:",
	"  name: web",
	"spec:",
	"  selector: { app: web }",
	"  ports:",
	"    - port: 80",
];
export const SVC_LINE = { kind: 1, selector: 5 };

export const CMD_WEB = "kubectl apply -f web.yaml";
export const OUT_WEB = "deployment.apps/web created";
export const CMD_SVC = "kubectl apply -f svc.yaml";
export const OUT_SVC = "service/web created";

export const SERVICE = {
	name: "web",
	clusterIP: "10.96.112.30",
	dns: "web.default.svc.cluster.local",
	slice: "web-8kzq2",
};

// scheduler 점수 (예시). null 은 filter 에서 제외된 node
export const SCORES = {
	a: [92, 90, 88],
	b: [80, 90, 88],
	c: [80, 78, 88],
	d: [79, null, 81],
};

// 명령형과 선언형 비교 (01)
export const IMPERATIVE = [
	"ssh node-1 docker run -d nginx",
	"ssh node-2 docker run -d nginx",
	"ssh node-3 docker run -d nginx",
];

export const RECAP = [
	{
		title: "왜 Kubernetes 인가",
		mark: "+",
		tone: "good",
		items: [
			"원하는 상태만 적으면 controller 가 계속 맞춰 간다",
			"node 가 죽어도 Pod 를 다시 만들어 스스로 복구한다",
			"replicas 숫자만 바꾸면 늘리고 줄일 수 있다",
			"클라우드든 온프레미스든 같은 API 와 YAML 로 다룬다",
		],
	},
	{
		title: "한계",
		mark: "−",
		tone: "bad",
		items: [
			"구성 요소가 많아 구조가 복잡하다",
			"제대로 쓰기까지 배우는 데 시간이 든다",
			"업그레이드·모니터링 같은 운영 부담이 있다",
		],
	},
];
