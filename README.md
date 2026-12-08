# SKIDLEAKS

> [!CAUTION]
> SKIDLEAKS is an **unofficial** rehost/fork. It uses the source code of the original **RDD ("Roblox Deployment Downloader")** by **Latte Softworks**.
>
> The only *official* host of RDD is [**`rdd.[latte.to]`**](https://rdd.latte.to) — original repository: [**`github.com/latte-soft/rdd`**](https://github.com/latte-soft/rdd). Latte Softworks is not responsible for any potential harm caused by using an unofficial fork/rehost of RDD, though anyone is free to fork off of or rehost RDD, as it is under the MIT license. RDD is a static website with none of its own backend infrastructure, binaries are fetched directly from Roblox's official content delivery network via [**`setup-aws.[rbxcdn.com]`**](https://setup-aws.rbxcdn.com).

Locally download Roblox deployments (Windows/Mac) directly from your browser!

### What is this?

SKIDLEAKS (formerly RDD in the original source) can assemble plain resources directly from Roblox's [`setup`](https://setup.rbxcdn.com) S3 storage bucket into a format the user would expect to be able to directly extract/run from. **Everything is fetched locally in your browser, without any additional required server resources!**

### Usage

```txt
[*] USAGE: ?channel=<CHANNEL_NAME>&binaryType=<BINARY_TYPE>&arch=<ARCH>&version=<VERSION_HASH>

    Binary Types:
    * WindowsPlayer
    * WindowsStudio64
    * MacPlayer
    * MacStudio

    Extra Notes:
    * If `channel` isn't provided, it will default to "LIVE" (the production channel)
```

### Extras

* [JSZip](https://github.com/Stuk/jszip) (Used for `WindowsPlayer`/`WindowsStudio` file extraction/generation)

### Credits / Original source

Based on the original RDD by Latte Softworks: <https://github.com/latte-soft/rdd>

## License

See file: [LICENSE](LICENSE)

Original work Copyright (c) 2024-2026 Latte Softworks <https://latte.to>, MIT License. See `LICENSE` for the full text.
