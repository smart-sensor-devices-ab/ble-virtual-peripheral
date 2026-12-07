# BleuIO Virtual Peripheral

A single-page Web Serial tool for configuring one BLE service on a BleuIO dongle. Choose a predefined peripheral template or edit a custom configuration.

## Run

```sh
npm install
npm run dev
```

Open the Vite URL in Chrome or Edge on localhost. Connect a BleuIO dongle, then select **Start Peripheral**. Use a second device with a BLE scanner to inspect the service and characteristic.

## Build and deploy

```sh
npm run test
npm run build
```

The build uses relative asset paths, so it works from either `https://www.bleuio.com/virtual-peripheral/` or `https://smart-sensor-devices-ab.github.io/ble-virtual-peripheral/dist/`.

For GitHub Pages deployed from the repository root, run `npm run build`, commit the complete `dist/` directory (including `assets/` and `bleuio-logo.png`), and push it. Then open the `/dist/` URL. Rebuild and commit `dist/` after each source change; pushing source files alone does not update the deployed page. Web Serial needs HTTPS (or localhost).

## Firmware and hardware

The app uses the documented `AT+CUSTOMSERVICE` command set, including a maximum of five characteristics, `VALUEB` for binary values, `AT+CUSTOMSERVICERESET` to clear unused slots, and `AT+ADVSTART` for connectable legacy advertising. The UART template uses the documented `X` write-without-response property. BleuIO accepts 16-bit UUIDs; if a dongle rejects one as an invalid parameter, the app retries with its Bluetooth Base UUID form. The dongle must have firmware that supports these commands. Command failures are shown in the UI. The official command reference does not give a single universal minimum firmware version for all models, so physical verification on the target dongle is required.

Templates are development examples, not certified implementations of complete Bluetooth profiles. The header uses the BleuIO logo stored in `public/bleuio-logo.png`.

When changing templates, a bonded phone may retain its previous GATT service list. Remove the phone's bond with the dongle and rediscover it if the new service UUID is missing. The application waits for BleuIO's asynchronous advertising-stopped event before resetting the custom service.

Hardware testing is still needed for USB connection, service discovery, central writes, notifications, and stop behavior. Automated tests cover template configurations, advertising generation, packet validation, UUID handling, value encoding, and serial response parsing.

Sources: [BleuIO AT commands](https://www.bleuio.com/getting_started/docs/commands/), [serial settings](https://www.bleuio.com/getting_started/docs/intro/).
