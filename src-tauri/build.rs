fn main() {
    if std::env::var("CARGO_CFG_TARGET_OS").as_deref() == Ok("macos") {
        cc::Build::new()
            .file("native/cloud.m")
            .flag("-fobjc-arc")
            .compile("folio_cloud");
        println!("cargo:rustc-link-lib=framework=Foundation");
        println!("cargo:rerun-if-changed=native/cloud.m");
    }
    tauri_build::build()
}
