# Haobo Zhao personal website

- Existing public repository [ZHBALEX/Zhbalex.GitHub.io](https://github.com/ZHBALEX/Zhbalex.GitHub.io), base branch `master`, canonical URL [zhbalex.github.io](https://zhbalex.github.io/).
- The owner requested a one-time update of the public homepage from the reviewed `redesign/research-home` working tree. Publish the Jekyll sources and web media via a fast-forward update to `master`. No recurring sync or other repository changes are in scope.
- The existing GitHub Pages project uses Jekyll. The homepage renders `index.md` with `_layouts/homepage.html`. Archive pages use `_layouts/archive.html`. Shared profile information comes from `_config.yml` and the existing Scholar workflow uses `_data/scholar_publications.yml`.
- The six local lab pages start at `lab/index.html`. They adapt the public-facing content of the owner's separate FSRG site. Internal profile notes and source-repository metadata are excluded.
- Standard build from the repository root with Ruby, Bundler and dependencies available uses `bundle exec jekyll build`. Preview with `bundle exec jekyll serve`. Build outside the tracked historical `_site` directory when preserving its contents.
- The frontend uses browser APIs and local media. No API keys are needed. The `assets/flow` files are derived presentation assets. Preserve their matching geometry, phase order and colour conventions. Do not include raw experimental or simulation archives.
- See [the current report](LATEST.md) for local checks. Scientific conversion tools and full data provenance remain in the local work area.
