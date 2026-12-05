<template>
  <main class="placeholder">
    <p class="phase">P0</p>
    <h1>MindMap</h1>
    <p>工程骨架与工具链已就绪，业务功能将在后续阶段实现。</p>
    <el-button type="primary">P0 OK</el-button>
  </main>
</template>

<style scoped>
.placeholder {
  min-height: 100vh;
  display: grid;
  place-content: center;
  gap: 0.75rem;
  padding: 2rem;
  text-align: center;
  font-family:
    Inter, 'Segoe UI', 'Microsoft YaHei', sans-serif;
  color: #1f2937;
  background: #f8fafc;
}

.phase {
  margin: 0;
  font-size: 0.875rem;
  font-weight: 700;
  letter-spacing: 0.12em;
  color: #2563eb;
}

h1,
p {
  margin: 0;
}

h1 {
  font-size: clamp(2.5rem, 8vw, 4.5rem);
}

.placeholder > p:last-child {
  color: #64748b;
}
</style>
