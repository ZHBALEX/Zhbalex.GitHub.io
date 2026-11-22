# Riemann Lab · 二维黎曼问题实验台

在线运行：https://zhbalex.github.io/riemann-lab/

本目录为独立的静态网页，包含实际求解器 solver.js、Web Worker 和交互界面。计算在访问者设备中执行。

完整可独立建库的工程下载：[riemann-lab-source.zip](riemann-lab-source.zip)。ZIP中包含网页、数值测试、性能测试、独立Python教学参考、绘图脚本、README、MIT许可和GitHub Pages部署workflow。

默认config6、128²、CFL=0.4、t=0.45。数值方法：MUSCL-MC + HLLC/HLLE + SSP-RK2。

[数值说明](docs/numerics.md) · [验证与实测](docs/validation.md)

![256²真实数值解](example-riemann6.png)

发布到既有个人网站的一个独立目录；源码包支持以后迁移成独立GitHub仓库。
