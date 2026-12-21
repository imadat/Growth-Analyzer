const [major, minor] = process.versions.node.split(".").map(Number);
const supported = major > 22 || (major === 22 && minor >= 12);

if (!supported) {
  console.error(
    `Growth Analyzer requires Node.js 22.12.0 or newer; current version is ${process.versions.node}.`,
  );
  console.error("Install a current Node.js LTS release, open a new terminal, and run the install again.");
  process.exit(1);
}
