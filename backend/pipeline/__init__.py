"""外部数据采集与清洗管道（设计文档第二章 2.3–2.8）。

阶段：crawl → parse → normalize → structurize → validate → store
每个阶段把产物写到 run 目录，可从任一阶段重跑，不重复抓取。
"""

__all__ = ["__version__"]
__version__ = "0.1.0"
