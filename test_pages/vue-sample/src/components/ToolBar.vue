<template>
  <v-app-bar color="light-blue" height="80">
    <!-- 네비게이션 아이콘: 넓은 화면에서는 Main 으로 이동 -->
    <v-app-bar-nav-icon
      class="hidden-sm-and-down"
      aria-label="Main 으로 이동"
      @click="linkItem('Main')"
    />

    <!-- 좁은 화면에서는 드롭다운 버튼 대신 같은 메뉴 목록을 연다 -->
    <v-menu location="bottom">
      <template #activator="{ props }">
        <v-app-bar-nav-icon
          class="hidden-md-and-up"
          aria-label="메뉴 열기"
          v-bind="props"
        />
      </template>

      <v-list>
        <v-list-item
          v-for="item in examples"
          :key="item"
          :title="item"
          @click="linkItem(item)"
        />
      </v-list>
    </v-menu>

    <v-app-bar-title>
      vue test toolbar
    </v-app-bar-title>

    <div class="d-flex align-center">
      <!-- 🌙 다크모드 토글 -->
      <v-tooltip location="bottom">
        <template #activator="{ props }">
          <v-btn
            icon
            aria-label="다크 테마 전환"
            v-bind="props"
            @click="toggleDark"
          >
            <v-icon icon="mdi-brightness-4" />
          </v-btn>
        </template>
        <span>dark theme</span>
      </v-tooltip>

      <!-- 📂 드롭다운 메뉴 -->
      <v-menu location="bottom">
        <template #activator="{ props }">
          <v-btn
            class="hidden-sm-and-down"
            variant="text"
            v-bind="props"
          >
            drop down menu
            <v-icon end icon="mdi-menu-down" />
          </v-btn>
        </template>

        <v-list>
          <v-list-item
            v-for="item in examples"
            :key="item"
            :title="item"
            @click="linkItem(item)"
          />
        </v-list>
      </v-menu>
    </div>
  </v-app-bar>
</template>

<script setup>
import { ref } from "vue";
import { useRouter } from "vue-router";
import { useTheme } from "vuetify";

const router = useRouter();
const theme = useTheme();

const examples = ref([
    "Main",
    "HelloWorld",
    "Alert",
    "BindMessage",
    "MyComponent",
    "DataList",
    "DataTable",
    "ModifyArray",
    "Draggable",
    "VuetifyDark",
]);

const linkItem = (name) => {
    router.push({ name }).catch(() => {});
};

const toggleDark = () => {
    const isDark = theme.global.current.value.dark;
    theme.change(isDark ? "light" : "dark");
    localStorage.setItem("dark_theme", (!isDark).toString());
};
</script>
