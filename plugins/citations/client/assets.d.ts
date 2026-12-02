declare module "*.csl?raw" {
  const content: string;
  export default content;
}
declare module "*.xml?raw" {
  const content: string;
  export default content;
}
declare module "*.wasm?url" {
  const url: string;
  export default url;
}
