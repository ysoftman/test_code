# argo-cd

- upstream [argo-cd chart](https://github.com/argoproj/argo-helm/tree/main/charts/argo-cd) 를 `Chart.yaml` 의 dependency 로 두고 버전을 고정한다.
  git 으로 관리하는 파일은 `Chart.yaml`, `Chart.lock`, `values-ysoftman.yaml`, `README-ysoftman.md`, `.gitignore`, `.helmignore` 다.
- `values-ysoftman.yaml` 은 upstream 값을 `argo-cd:` 키(dependency 이름) 아래에 쓴다. `global:` 만 최상위에 둔다 (helm 이 subchart 로 전달).
- 클론 직후에는 upstream chart 가 없으므로 `Chart.lock` 에 고정된 버전을 `charts/` 로 받는다 (git 미추적).

```bash
# argo helm repo 등록 (최초 1회, 없으면 dependency build 가 "no repository definition" 으로 실패)
helm repo add argo https://argoproj.github.io/argo-helm

# 이 디렉토리(helm/argo-cd)에서 실행
helm dependency build .
```

- 버전을 올릴 때는 `Chart.yaml` > dependencies > version 과 appVersion 을 바꾸고 `helm dependency update .` 로 `Chart.lock` 을 갱신한 뒤 아래 설치 명령을 실행한다.
  올릴 버전은 `helm repo update argo && helm search repo argo/argo-cd --versions | head` 로 확인한다 (Chart.yaml 에는 CHART VERSION 을 쓴다).
  helm-diff 플러그인(3.12.4)은 helm 4 에서 `--validate` flag 충돌로 실패하므로,
  변경 확인은 `helm get manifest argocd` 와 `helm template` 결과를 직접 비교한다.

- ⚠️ 이 디렉토리에 다른 chart 복사본(예전 방식의 중첩 `argo-cd/`)이나 tgz 를 두지 않는다.
  helm 이 릴리스 secret 에 통째로 패키징해서 k8s secret 1MB 제한을 초과해 upgrade 가 실패한다.
  `charts/` 의 dependency tgz 만 예외다.

- argo-cd 설치

```bash
# 설치/업그레이드시 (이 디렉토리에서 실행)
helm upgrade --install argocd . \
--namespace argocd \
--create-namespace \
--values values-ysoftman.yaml

# 서비스 연결시
# admin / ysoftman
kubectl port-forward service/argocd-server -n argocd 8080:443

# 또는 ingress 활성화 설정되어 있는 경우
# minikube tunnel 명령을 사용해야 외부에서 80, 443 포트로 직접 접근, 127.0.0.1로 포트 포워딩
# sudo vim /etc/hosts 수정
# 127.0.0.1  argocd.ysoftman
http://argocd.ysoftman

# helm 리스트
helm list -A

# 삭제시
helm uninstall argocd --namespace argocd
```

- colima 환경에서 argocd-dex-server runAsNonRoot 에러 발생하면, deployment > spec > template > spec > 0(argocd-dex) > securityContext > runAsNonRoot: false 로 변경
- argocd notification - slack 연동<https://argo-cd.readthedocs.io/en/stable/operator-manual/notifications/services/slack/>

```bash
# 기본 트리거 설정을 다음과 같이 설치하면 configmap 에 추가된다.
kubectl apply -n argocd -f https://raw.githubusercontent.com/argoproj/argo-cd/stable/notifications_catalog/install.yaml

# argocd-notifications-secret 에 슬랙 토큰을 추가한다.
# 참고로 stringData 로 저장하면 data 로 바뀌고 값은 base64 인코딩된다.
kind: Secret
stringData:
  slack-token: <slack oauth access token>

# argocd-notifications-cm 슬랙 사용시 위에서 저장한 시크릿을 토큰으로 참조하도록 한다.
kind: ConfigMap
data:
  context: |
    argocdUrl: https://argocd.ysoftman
  service.slack: |
    token: $slack-token

# 알림을 발생한 앱에 annotations 설정
apiVersion: argoproj.io/v1alpha1
kind: Application
metadata:
  annotations:
    notifications.argoproj.io/subscribe.on-sync-running.slack: my_channel
    notifications.argoproj.io/subscribe.on-sync-succeeded.slack: my_channel
```
