/* eslint-disable */
import { createRouter, createWebHashHistory } from "vue-router";
import Alert from "@/components/Alert.vue";
import BindMessage from "@/components/BindMessage.vue";
import DataList from "@/components/DataList.vue";
import DataTable from "@/components/DataTable.vue";
import Draggable from "@/components/Draggable.vue";
import HelloWorld from "@/components/HelloWorld.vue";
import ModifyArray from "@/components/ModifyArray.vue";
import MyComponent from "@/components/MyComponent.vue";
import NotFound from "@/components/NotFound.vue";
import VuetifyDark from "@/components/VuetifyDark.vue";

const routes = [
  {
    path: "/",
    name: "Main",
    component: HelloWorld, // 또는 별도 Main 컴포넌트
  },
  {
    path: "/helloworld",
    name: "HelloWorld",
    component: HelloWorld,
  },
  {
    path: "/alert",
    name: "Alert",
    component: Alert,
  },
  {
    path: "/modifyarray",
    name: "ModifyArray",
    component: ModifyArray,
  },
  {
    path: "/bindmessage",
    name: "BindMessage",
    component: BindMessage,
  },
  {
    path: "/datalist",
    name: "DataList",
    component: DataList,
  },
  {
    path: "/datatable",
    name: "DataTable",
    component: DataTable,
  },
  {
    path: "/mycomponent",
    name: "MyComponent",
    component: MyComponent,
  },
  {
    path: "/draggable",
    name: "Draggable",
    component: Draggable,
  },
  {
    path: "/vuetifydark",
    name: "VuetifyDark",
    component: VuetifyDark,
  },
  {
    path: "/:pathMatch(.*)*",
    name: "NotFound",
    component: NotFound,
  },
];

const router = createRouter({
  // GitHub Pages 는 서브패스의 404.html 을 쓰지 않아 history 모드 딥링크/새로고침이 404 가 된다.
  // hash 모드는 경로를 # 뒤에 두어 서버는 항상 index.html 만 받는다 (예: /test_code/vue-sample/#/alert).
  // base 는 넘기지 않는다: hash 모드는 # 앞 경로로 현재 페이지 경로를 그대로 쓴다.
  history: createWebHashHistory(),
  routes,
});

export default router;
