# helm test

- minikube 환경 사용시

```bash
# 기존 minikube 삭제 후 새로 시작
minikube delete
minikube start
# ingress-nginx 활성화
minikube addons enable ingress
minikube addons enable ingress-dns
# minikube 선택
kubectx minikube
```

- colima k8s(k3s) 환경 사용시

```bash
# colima + k8s 시작
colima start --cpu 4 --memory 4 --kubernetes
# k8s 설정 리셋(필요시)
colima k8s reset
# colima 선택(colima 시작하면 자동 선택)
kubectx colima
```

- kiri k8s(k3s) 환경 사용시

```bash
# kiri k8s 시작(kiri VM 안의 kiri-k8s 컨테이너 하나로 k3s 를 띄우고 kubeconfig 에 kiri context 를 쓴다)
kiri k8s start
# 상태 확인
kiri k8s status
# 클러스터 삭제(필요시, 리소스를 모두 지우고 다음 start 때 빈 클러스터를 새로 만든다)
kiri k8s delete
# kiri 선택
kubectx kiri
```

- colima k8s 는 k3s 기반으로 traefik ingress controller 가 기본 내장되어 있어 별도의 ingress controller 설치가 필요 없다.
  각 chart 의 values-ysoftman.yaml 에서 `ingressClassName: traefik` 을 사용한다.
- kiri k8s 도 k3s 기반이지만 k3s 를 `--disable traefik` 으로 띄워 traefik 이 없다.
  k3s 에는 `--enable` 플래그가 없고 `kiri k8s set --k3s-arg` 는 인자를 덧붙이기만 해서 traefik 을 다시 켤 수 없다.
  대신 kiri 는 LoadBalancer service 의 포트를 mac 의 localhost 에 자동으로 열어 준다(<https://docs.runkiri.com/kubernetes/>).
  그래서 traefik 만 LoadBalancer(80/443)로 설치하면 colima 와 같은 `ingressClassName: traefik`, `*.ysoftman` 호스트를 그대로 쓸 수 있다.
  설치는 아래 [kiri k8s traefik 설치](#kiri-k8s-traefik-설치) 참고.

```bash
# traefik 동작 확인 (kube-system 네임스페이스)
kubectl get pods -n kube-system -l app.kubernetes.io/name=traefik
kubectl get ingressclass
# kiri k3s 실행 인자 확인(--disable traefik)
docker --context kiri inspect kiri-k8s --format '{{json .Args}}'
```

## colima k8s 버전 업그레이드

- k8s 버전은 `~/.config/colima/default/colima.yaml` 의 `kubernetes.version` 에 고정되어 있다(k3s 릴리스 이름과 정확히 같아야 한다).
  설치 가능한 버전은 <https://update.k3s.io/v1-release/channels> 에서 확인한다.
- 이 값을 바꾸고 colima 를 재시작하면 colima 가 k3s 바이너리만 교체한다(reset 하지 않아 클러스터 데이터는 유지된다).
- minor 버전은 한 단계씩 올린다(예: 1.33 → 1.34 → 1.35). 다운그레이드는 지원하지 않으므로 먼저 백업한다.

```bash
# 현재 버전 확인
kubectl --context colima get nodes
# 제거 예정 API 를 쓰는 리소스가 있는지 확인(removed_release 가 올릴 버전 이하면 먼저 정리)
kubectl --context colima get --raw /metrics | rg apiserver_requested_deprecated_apis

# 백업: k3s 를 멈추고 sqlite DB 를 복사
colima ssh -- sudo systemctl stop k3s
colima ssh -- sudo cp -a /var/lib/rancher/k3s/server/db /var/lib/rancher/k3s/server/db.bak-v1.33.4

# colima.yaml 의 kubernetes.version 을 다음 minor 로 수정(예: v1.34.13+k3s1) 후 재시작
colima stop && colima start
# 노드가 Ready 이고 argocd 앱들이 Healthy 인지 확인한 뒤 다음 minor 로 반복
kubectl --context colima get nodes
kubectl --context colima -n argocd get applications

# 문제가 생기면 백업으로 복구: colima.yaml 의 version 을 이전 값으로 되돌리고 db 를 복원
colima ssh -- sudo systemctl stop k3s
colima ssh -- sudo rm -rf /var/lib/rancher/k3s/server/db
colima ssh -- sudo cp -a /var/lib/rancher/k3s/server/db.bak-v1.33.4 /var/lib/rancher/k3s/server/db
colima stop && colima start
```

- 프로비저닝
  - ./argo-cd 에서 argocd-cd 설치
  - ./argocd-apps 에서 argocd applications(app)들을 관리하는 app 설치

## kiri k8s 버전 변경

- k3s 버전은 `kiri k8s set --version <태그>` 로 정한다. 태그는 rancher/k3s 이미지 태그 형식이다
  (예: `v1.37.1-k3s1`, kiri 기본값으로 되돌릴 때는 `default`).
- kiri 안내상 바꾼 버전은 노드(kiri-k8s 컨테이너)를 다시 만들 때 적용된다.
  `kiri k8s stop` 은 상태를 유지하지만 `kiri k8s delete` 는 클러스터 리소스를 모두 지운다.
- 클러스터 데이터(`/var/lib/rancher/k3s`)는 kiri 엔진의 `kiri-k8s` docker volume 에 있다.

```bash
# 현재 버전 확인
kiri k8s status
kubectl --context kiri get nodes
# 버전 지정
kiri k8s set --version v1.37.1-k3s1
```

## kiri k8s traefik 설치

- kiri 의 k3s 이미지에 들어 있는 traefik chart(`/var/lib/rancher/k3s/server/static/charts/traefik-*.tgz`)를
  k3s 내장 traefik 과 같은 방식(helm-controller 의 HelmChart)으로 kube-system 에 설치한다. IngressClass 도 colima 와 같은 `traefik` 이 된다.
- chart 기본 이미지 태그(`rancher/mirrored-library-traefik:v3.7.1`)는 레지스트리에 없어 ImagePullBackOff 가 나므로,
  k3s 바이너리에 들어 있는 내장 traefik manifest 의 values(이미지 태그 등)를 그대로 쓴다.
  아래 chart 파일명과 values 는 k3s v1.37.1-k3s1 기준이라 k3s 버전을 바꾸면 다시 확인한다.
  `global.systemDefaultRegistry` 의 `%{SYSTEM_DEFAULT_REGISTRY_RAW}%` 는 k3s manifests 디렉토리에서만 치환되어 뺐다.
- traefik service(LoadBalancer 80/443)가 뜨면 kiri 가 mac 의 80/443 을 열어 traefik 으로 보낸다.
  kiri 의 `*.kiri.localhost` 라우터는 그동안 80/443 을 비켜 주므로(`kiri domains` 에 `a container has the port for now`),
  traefik 이 떠 있는 동안 `<컨테이너이름>.kiri.localhost` 는 traefik 의 `404 page not found` 로 간다.
  컨테이너 이름 주소가 필요하면 `kiri domains set --http 8080 --https 8443` 으로 라우터를 다른 포트로 옮긴다.
- 443 은 kiri 가 TLS 를 풀지 않고 그대로 넘겨서 traefik 기본 인증서(`CN=TRAEFIK DEFAULT CERT`)가 보인다.
- `kiri k8s delete` 로 클러스터를 지우면 다시 적용해야 한다.

```bash
# k3s 에 들어 있는 chart 파일명과 내장 traefik values 확인
docker --context kiri exec kiri-k8s ls /var/lib/rancher/k3s/server/static/charts/
docker --context kiri exec kiri-k8s sh -c 'grep -a -B14 -A10 "repository: \"rancher/mirrored-library-traefik\"" /bin/k3s'

# traefik 설치
kubectl --context kiri apply -f - <<'EOF'
apiVersion: helm.cattle.io/v1
kind: HelmChart
metadata:
  name: traefik-crd
  namespace: kube-system
spec:
  forceConflicts: true
  failurePolicy: retry
  chart: https://%{KUBERNETES_API}%/static/charts/traefik-crd-41.4.2+up41.4.0.tgz
---
apiVersion: helm.cattle.io/v1
kind: HelmChart
metadata:
  name: traefik
  namespace: kube-system
spec:
  forceConflicts: true
  failurePolicy: retry
  chart: https://%{KUBERNETES_API}%/static/charts/traefik-41.4.2+up41.4.0.tgz
  valuesContent: |-
    deployment:
      podAnnotations:
        prometheus.io/port: "8082"
        prometheus.io/scrape: "true"
    providers:
      kubernetesIngress:
        publishedService:
          enabled: true
    priorityClassName: "system-cluster-critical"
    image:
      repository: "rancher/mirrored-library-traefik"
      tag: "3.7.13"
    tolerations:
    - key: "CriticalAddonsOnly"
      operator: "Exists"
    - key: "node-role.kubernetes.io/control-plane"
      operator: "Exists"
      effect: "NoSchedule"
    service:
      spec:
        ipFamilyPolicy: "PreferDualStack"
EOF

# 동작 확인
kubectl --context kiri -n kube-system rollout status deploy/traefik
kubectl --context kiri get ingressclass
# HTTP 80, HTTPS 443 이 "a container has the port for now" 면 traefik 이 포트를 쥔 상태
kiri domains
kiri diag logs -n 300 | rg 'Kubernetes service published'
curl -s http://argocd.ysoftman/ | rg -o '<title>[^<]*</title>'
curl -sk https://argocd.ysoftman/ | rg -o '<title>[^<]*</title>'
```
