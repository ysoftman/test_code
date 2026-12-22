<template>
  <v-container fluid>
    <v-switch
      label="dark / light"
      v-model="enableDark"
    />

    <v-btn>Default</v-btn>
    <v-btn color="green">Green</v-btn>
    <v-btn color="red">Red</v-btn>
    <v-btn color="blue">Blue</v-btn>

    <br /><br />

    <v-btn disabled>Disabled</v-btn>

    <br /><br />

    <v-btn color="success">Success</v-btn>
    <v-btn color="error">Error</v-btn>
    <v-btn color="warning">Warning</v-btn>
    <v-btn color="info">Info</v-btn>
  </v-container>
</template>

<script setup>
import { computed } from "vue";
import { useTheme } from "vuetify";

const theme = useTheme();
// 상단 바에서 바꿔도 스위치가 따라오도록 현재 테마를 그대로 읽는다
const enableDark = computed({
    get: () => theme.global.current.value.dark,
    set: (dark) => {
        theme.change(dark ? "dark" : "light");
        localStorage.setItem("dark_theme", dark.toString());
    },
});
</script>

