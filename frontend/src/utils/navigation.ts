export function go(path: string) {
  const route = `/${path.replace(/^\//, "")}`;
  uni.navigateTo({ url: route });
}
export function switchTab(path: string) {
  const route = `/${path.replace(/^\//, "")}`;
  uni.switchTab({ url: route });
}
export function toast(message: string) {
  uni.showToast({ title: message, icon: "none", duration: 2400 });
}
